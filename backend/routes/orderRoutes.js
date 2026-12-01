
const express = require('express');
const router = express.Router();

// API gợi ý địa chỉ giao hàng
router.get('/address-suggestions', async (req, res) => {
  const keyword = req.query.q;

  if (!keyword || keyword.trim().length < 3) {
    return res.json({
      success: true,
      data: []
    });
  }

  try {
    const url = new URL('https://photon.komoot.io/api/');

    url.searchParams.append('q', keyword.trim());
    url.searchParams.append('limit', '6');
    url.searchParams.append('lang', 'en');
    url.searchParams.append('lat', '10.8231');
    url.searchParams.append('lon', '106.6297');
    url.searchParams.append('zoom', '10');

    let response;

    try {
      response = await fetch(url, {
        headers: {
          'User-Agent': 'Nha2Dua/1.0 (contact: khangtruong0211@gmail.com)'
        },
        signal: AbortSignal.timeout(15000)
      });
    } catch (fetchError) {
      console.log('PHOTON FETCH ERROR:', fetchError);
      throw new Error('Render không kết nối được Photon: ' + fetchError.message);
    }

    if (!response.ok) {
      throw new Error('Không thể kết nối dịch vụ tìm kiếm địa chỉ!');
    }

    const result = await response.json();

    const suggestions = result.features
      .filter(item => {
        const p = item.properties;
        const country = (p.country || '').toLowerCase();

        return p.countrycode === 'VN' ||
               country.includes('vietnam') ||
               country.includes('việt nam');
      })
      .map(item => {
        const p = item.properties;

        const parts = [
          p.name,
          p.street,
          p.district,
          p.city,
          p.state,
          p.country
        ];

        const address = [...new Set(
          parts.filter(part => part && part.trim())
        )].join(', ');

        return {
          address: address,
          lat: item.geometry.coordinates[1],
          lon: item.geometry.coordinates[0]
        };
      });

    res.json({
      success: true,
      data: suggestions
    });

  } catch (error) {
    console.log('Lỗi tìm địa chỉ:', error);

    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

const db = require('../config/db');

// ========================================
// CẤU HÌNH OPENSTREETMAP
// ========================================

// Địa chỉ cửa hàng
const SHOP_LOCATION = {
  lat: 10.7386,
  lon: 106.6786
};

// Đổi YOUR_EMAIL thành email liên hệ thật của bạn
const USER_AGENT = 'Nha2Dua/1.0 (contact: khangtruong0211@gmail.com)';

// Lưu kết quả tìm tọa độ để không gọi API nhiều lần
const locationCache = new Map();

// Xếp hàng các yêu cầu, cách nhau ít nhất 1,1 giây
let nominatimQueue = Promise.resolve();
let lastNominatimRequest = 0;

async function searchLocation(address) {
  const cleanAddress = address.trim().toLowerCase();

  // Nếu đã tìm địa chỉ này thì lấy từ cache
  if (locationCache.has(cleanAddress)) {
    return locationCache.get(cleanAddress);
  }

  const request = async () => {
    const waitTime = 1100 - (Date.now() - lastNominatimRequest);

    if (waitTime > 0) {
      await new Promise(resolve => setTimeout(resolve, waitTime));
    }

    lastNominatimRequest = Date.now();

    const url = new URL('https://nominatim.openstreetmap.org/search');

    url.searchParams.append('q', address);
    url.searchParams.append('format', 'jsonv2');
    url.searchParams.append('limit', '1');
    url.searchParams.append('countrycodes', 'vn');
    url.searchParams.append('accept-language', 'vi,en');

    const response = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT
      }
    });

    if (!response.ok) {
      throw new Error(
        'OpenStreetMap đang bận hoặc từ chối yêu cầu. Vui lòng thử lại sau.'
      );
    }

    const data = await response.json();

    console.log('========== OPENSTREETMAP ==========');
    console.log('Địa chỉ tìm kiếm:', address);
    console.log('HTTP Status:', response.status);
    console.log('Kết quả trả về:', JSON.stringify(data));
    console.log('===================================');

    if (!data || data.length === 0) {
      throw new Error(
        'Không tìm thấy địa chỉ. Vui lòng nhập địa chỉ cụ thể hơn!'
      );
    }

    const result = {
      lat: Number(data[0].lat),
      lon: Number(data[0].lon)
    };

    if (!Number.isFinite(result.lat) || !Number.isFinite(result.lon)) {
      throw new Error('Không lấy được tọa độ địa chỉ!');
    }

    // Lưu tọa độ vào cache
    locationCache.set(cleanAddress, result);

    return result;
  };

  const result = nominatimQueue.then(request, request);

  // Đảm bảo hàng đợi vẫn hoạt động nếu một yêu cầu bị lỗi
  nominatimQueue = result.catch(() => {});

  return result;
}

// ========================================
// TÍNH KHOẢNG CÁCH ĐƯỜNG CHIM BAY
// ========================================

function tinhKhoangCach(lat1, lon1, lat2, lon2) {
  const R = 6371; // Bán kính Trái Đất (km)

  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * Math.PI / 180) *
    Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) *
    Math.sin(dLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  return R * c;
}

// ========================================
// TÍNH PHÍ GIAO HÀNG
// ========================================

function tinhPhiGiaoHang(khoangCach) {
  if (khoangCach < 5) {
    return 20000;
  } else if (khoangCach < 10) {
    return 30000;
  } else if (khoangCach < 20) {
    return 45000;
  } else if (khoangCach < 30) {
    return 60000;
  } else {
    return 80000;
  }
}

// Hàm tính phí dùng chung cho xem trước và tạo đơn
async function tinhThongTinGiaoHang(shippingAddress) {
  // Chỉ tìm tọa độ địa chỉ khách hàng
  const customerLocation = await searchLocation(shippingAddress);

  // Tọa độ cửa hàng đã khai báo sẵn
  const distance = tinhKhoangCach(
    SHOP_LOCATION.lat,
    SHOP_LOCATION.lon,
    customerLocation.lat,
    customerLocation.lon
  );

  const shippingFee = tinhPhiGiaoHang(distance);

  return {
    distance: Number(distance.toFixed(2)),
    shipping_fee: shippingFee
  };
}

// ========================================
// 1. LẤY DANH SÁCH ĐƠN HÀNG
// ========================================

router.get('/', async (req, res) => {
  const { user_id } = req.query;

  try {
    let sql = `
      SELECT o.*, u.email AS user_email
      FROM orders o
      LEFT JOIN users u ON o.user_id = u.id
    `;

    const params = [];

    if (user_id) {
      sql += ' WHERE o.user_id = ?';
      params.push(Number(user_id));
    }

    sql += ' ORDER BY o.created_at DESC';

    const [orders] = await db.query(sql, params);

    if (user_id && orders.length > 0) {
      const orderIds = orders.map(o => o.id);

      const [allItems] = await db.query(
        'SELECT * FROM order_items WHERE order_id IN (?)',
        [orderIds]
      );

      const ordersWithItems = orders.map(o => ({
        ...o,
        items: allItems.filter(
          it => Number(it.order_id) === Number(o.id)
        )
      }));

      return res.json({
        success: true,
        data: ordersWithItems
      });
    }

    res.json({
      success: true,
      data: orders
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// ========================================
// 2. LẤY CHI TIẾT SẢN PHẨM TRONG ĐƠN HÀNG
// ========================================

router.get('/:id/items', async (req, res) => {
  try {
    const [items] = await db.query(
      'SELECT * FROM order_items WHERE order_id = ?',
      [req.params.id]
    );

    res.json({
      success: true,
      data: items
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// ========================================
// 3. TÍNH PHÍ GIAO HÀNG TRƯỚC KHI ĐẶT
// ========================================

router.post('/shipping-fee', async (req, res) => {
  const { shipping_address } = req.body;

  if (!shipping_address || !shipping_address.trim()) {
    return res.status(400).json({
      success: false,
      message: 'Vui lòng nhập địa chỉ giao hàng!'
    });
  }

  try {
    const shippingInfo = await tinhThongTinGiaoHang(
      shipping_address
    );

    res.json({
      success: true,
      distance: shippingInfo.distance,
      shipping_fee: shippingInfo.shipping_fee
    });

  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// ========================================
// 4. TẠO ĐƠN HÀNG (COD HOẶC CHUYỂN KHOẢN)
// ========================================

router.post('/', async (req, res) => {
  const {
    user_id,
    receiver_name,
    receiver_phone,
    shipping_address,
    note,
    payment_method,
    items
  } = req.body;

  if (!user_id) {
    return res.status(401).json({
      success: false,
      message: 'Vui lòng đăng nhập trước khi đặt hàng!'
    });
  }

  if (
    !receiver_name ||
    !receiver_phone ||
    !shipping_address ||
    !Array.isArray(items) ||
    items.length === 0
  ) {
    return res.status(400).json({
      success: false,
      message: 'Vui lòng nhập đầy đủ thông tin nhận hàng và giỏ hàng!'
    });
  }

  const method = payment_method || 'cod';

  if (method !== 'cod' && method !== 'bank_transfer') {
    return res.status(400).json({
      success: false,
      message: 'Phương thức thanh toán không hợp lệ!'
    });
  }

  try {
    // Tính tiền sản phẩm
    const subtotal = items.reduce(
      (sum, item) =>
        sum + Number(item.price) * Number(item.quantity),
      0
    );

    // Backend tự tìm tọa độ và tính phí giao hàng
    const shippingInfo = await tinhThongTinGiaoHang(
      shipping_address
    );

    const shippingFee = shippingInfo.shipping_fee;

    // Tổng tiền = tiền sản phẩm + phí giao hàng
    const totalAmount = subtotal + shippingFee;

    const orderCode = 'ORD' + Date.now().toString().slice(-9);

    // Lưu đơn hàng vào database
    const [orderResult] = await db.query(
      `INSERT INTO orders (
        order_code, user_id, status, payment_method,
        payment_status, total_amount, shipping_fee,
        receiver_name, receiver_phone, shipping_address, note
      )
      VALUES (?, ?, 'pending', ?, 'unpaid', ?, ?, ?, ?, ?, ?)`,
      [
        orderCode,
        Number(user_id),
        method,
        totalAmount,
        shippingFee,
        receiver_name,
        receiver_phone,
        shipping_address,
        note || null
      ]
    );

    const orderId = orderResult.insertId;

    // Lưu sản phẩm và cập nhật tồn kho
    for (const item of items) {
      await db.query(
        `INSERT INTO order_items
        (order_id, product_id, product_name, unit_price, quantity)
        VALUES (?, ?, ?, ?, ?)`,
        [
          orderId,
          item.id,
          item.name,
          item.price,
          item.quantity
        ]
      );

      await db.query(
        `UPDATE products
        SET stock_quantity = GREATEST(stock_quantity - ?, 0)
        WHERE id = ?`,
        [item.quantity, item.id]
      );
    }

    res.status(201).json({
      success: true,
      order_id: orderId,
      order_code: orderCode,
      payment_method: method,
      subtotal: subtotal,
      shipping_fee: shippingFee,
      distance: shippingInfo.distance,
      total_amount: totalAmount,
      message: 'Đặt hàng thành công!'
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// ========================================
// 5. CẬP NHẬT TRẠNG THÁI ĐƠN HÀNG & THANH TOÁN
// ========================================

router.put('/:id/status', async (req, res) => {
  const { status, payment_status } = req.body;

  try {
    await db.query(
      'UPDATE orders SET status = ?, payment_status = ? WHERE id = ?',
      [status, payment_status, req.params.id]
    );

    res.json({
      success: true,
      message: 'Cập nhật trạng thái thành công'
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

module.exports = router;
