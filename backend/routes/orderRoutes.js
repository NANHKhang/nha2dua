const express = require('express');
const router = express.Router();

// API gợi ý địa chỉ giao hàng
// API gợi ý địa chỉ giao hàng bằng Geoapify
router.get('/address-suggestions', async (req, res) => {
  const keyword = req.query.q;

  if (!keyword || keyword.trim().length < 3) {
    return res.json({ success: true, data: [] });
  }

  try {
    const apiKey = process.env.GEOAPIFY_API_KEY;

    if (!apiKey) {
      throw new Error('Chưa cấu hình GEOAPIFY_API_KEY trên server!');
    }

    const url = new URL('https://api.geoapify.com/v1/geocode/autocomplete');

    url.searchParams.append('text', keyword.trim());
    url.searchParams.append('format', 'json');
    url.searchParams.append('limit', '6');
    url.searchParams.append('filter', 'countrycode:vn');
    url.searchParams.append('bias', 'proximity:106.6297,10.8231');
    url.searchParams.append('lang', 'vi');
    url.searchParams.append('apiKey', apiKey);

    const response = await fetch(url);

    if (!response.ok) {
      throw new Error('Geoapify không thể tìm địa chỉ. Mã lỗi: ' + response.status);
    }

    const result = await response.json();

    const suggestions = (result.results || [])
      .filter(item =>
        Number.isFinite(Number(item.lat)) &&
        Number.isFinite(Number(item.lon))
      )
      .map(item => ({
        address: item.formatted,
        lat: Number(item.lat),
        lon: Number(item.lon)
      }));

    res.json({
      success: true,
      data: suggestions
    });

  } catch (error) {
    console.log('GEOAPIFY SUGGESTION ERROR:', error);

    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

const db = require('../config/db');

// [RÀNG BUỘC SĐT] SĐT Việt Nam: 10 số, bắt đầu 03/05/07/08/09 (hoặc +84)
function chuanHoaSDT(phone) {
  return String(phone || '').replace(/[\s.\-()]/g, '');
}
function sdtHopLe(phone) {
  return /^(0|\+84)(3|5|7|8|9)\d{8}$/.test(chuanHoaSDT(phone));
}

// ========================================
// CẤU HÌNH OPENSTREETMAP
// ========================================

// Địa chỉ cửa hàng
const SHOP_LOCATION = {
  lat: 10.7386,
  lon: 106.6786
};

// Lưu kết quả tìm tọa độ
const locationCache = new Map();

// Tìm tọa độ địa chỉ bằng Geoapify
async function searchLocation(address) {
  const cleanAddress = address.trim().toLowerCase();

  if (locationCache.has(cleanAddress)) {
    return locationCache.get(cleanAddress);
  }

  const apiKey = process.env.GEOAPIFY_API_KEY;

  if (!apiKey) {
    throw new Error('Chưa cấu hình GEOAPIFY_API_KEY!');
  }

  const url = new URL('https://api.geoapify.com/v1/geocode/search');

  url.searchParams.append('text', address);
  url.searchParams.append('format', 'json');
  url.searchParams.append('limit', '1');
  url.searchParams.append('filter', 'countrycode:vn');
  url.searchParams.append('lang', 'vi');
  url.searchParams.append('apiKey', apiKey);

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error('Geoapify tìm địa chỉ thất bại. Mã lỗi: ' + response.status);
  }

  const data = await response.json();

  if (!data.results || data.results.length === 0) {
    throw new Error('Không tìm thấy địa chỉ. Vui lòng nhập cụ thể hơn!');
  }

  const result = {
    lat: Number(data.results[0].lat),
    lon: Number(data.results[0].lon)
  };

  if (!Number.isFinite(result.lat) || !Number.isFinite(result.lon)) {
    throw new Error('Tọa độ địa chỉ không hợp lệ!');
  }

  locationCache.set(cleanAddress, result);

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

async function tinhThongTinGiaoHang(shippingAddress, shippingLat, shippingLon) {
  if (
    shippingLat === undefined ||
    shippingLon === undefined ||
    !Number.isFinite(Number(shippingLat)) ||
    !Number.isFinite(Number(shippingLon))
  ) {
    throw new Error('Vui lòng chọn địa chỉ giao hàng từ danh sách gợi ý!');
  }

  const lat = Number(shippingLat);
  const lon = Number(shippingLon);

  if (
    lat < -90 || lat > 90 ||
    lon < -180 || lon > 180
  ) {
    throw new Error('Tọa độ địa chỉ không hợp lệ!');
  }

  const distance = tinhKhoangCach(
    SHOP_LOCATION.lat,
    SHOP_LOCATION.lon,
    lat,
    lon
  );

  const shippingFee = tinhPhiGiaoHang(distance);

  return {
    distance: Number(distance.toFixed(2)),
    shipping_fee: shippingFee,
    lat: lat,
    lon: lon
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
  const { shipping_address, shipping_lat, shipping_lon } = req.body;

  if (!shipping_address || !shipping_address.trim()) {
    return res.status(400).json({
      success: false,
      message: 'Vui lòng nhập địa chỉ giao hàng!'
    });
  }

  try {
    const shippingInfo = await tinhThongTinGiaoHang(
      shipping_address,
      shipping_lat,
      shipping_lon
    );

    res.json({
      success: true,
      distance: shippingInfo.distance,
      shipping_fee: shippingInfo.shipping_fee,
      lat: shippingInfo.lat,
      lon: shippingInfo.lon
    });

  } catch (error) {
    res.status(400).json({
      success: false,
      message: error.message
    });
  }
});

// ========================================
// HÀM DÙNG CHUNG: TẠO LỖI CHO NGƯỜI DÙNG + TRẢ LẠI TỒN KHO
// ========================================

// Tạo lỗi có mã trạng thái (400 = lỗi người dùng, 404 = không tìm thấy...)
function loiNguoiDung(message, status = 400, code = null) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

// Cộng lại số lượng vào kho khi đơn bị hủy
async function traLaiTonKho(conn, orderId) {
  const [items] = await conn.query(
    'SELECT product_id, quantity FROM order_items WHERE order_id = ?',
    [orderId]
  );

  for (const it of items) {
    await conn.query(
      'UPDATE products SET stock_quantity = stock_quantity + ? WHERE id = ?',
      [it.quantity, it.product_id]
    );
  }
}

// ========================================
// 4. TẠO ĐƠN HÀNG (COD HOẶC CHUYỂN KHOẢN)
// ========================================

router.post('/', async (req, res) => {
  const {
    user_id,
    receiver_name,
    receiver_phone,
    shipping_address,
    shipping_lat,
    shipping_lon,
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

  if (!sdtHopLe(receiver_phone)) {
    return res.status(400).json({
      success: false,
      message: 'Số điện thoại không hợp lệ! Vui lòng nhập 10 số, bắt đầu bằng 03, 05, 07, 08 hoặc 09.'
    });
  }

  // KIỂM TRA TỌA ĐỘ ĐỊA CHỈ
  if (shipping_lat === undefined || shipping_lon === undefined) {
    return res.status(400).json({
      success: false,
      message: 'Vui lòng chọn địa chỉ giao hàng từ danh sách gợi ý!'
    });
  }

  const method = payment_method || 'cod';

  if (method !== 'cod' && method !== 'bank_transfer') {
    return res.status(400).json({
      success: false,
      message: 'Phương thức thanh toán không hợp lệ!'
    });
  }

  const conn = await db.getConnection();

  try {
    // Backend tự tính phí giao hàng
    let shippingInfo;
    try {
      shippingInfo = await tinhThongTinGiaoHang(
        shipping_address,
        shipping_lat,
        shipping_lon
      );
    } catch (e) {
      throw loiNguoiDung(e.message);
    }
    const shippingFee = shippingInfo.shipping_fee;

    // Bắt đầu giao dịch: có lỗi ở đâu thì hoàn tác hết
    await conn.beginTransaction();

    // Kiểm tra từng sản phẩm bằng dữ liệu THẬT trong database
    // (không tin giá và tên do trình duyệt gửi lên)
    let subtotal = 0;
    const lines = [];

    for (const item of items) {
      const qty = Number(item.quantity);

      if (!Number.isInteger(qty) || qty <= 0) {
        throw loiNguoiDung('Số lượng sản phẩm không hợp lệ!');
      }

      // FOR UPDATE: khóa dòng để 2 người không mua trùng món cuối cùng
      const [rows] = await conn.query(
        'SELECT id, name, price, stock_quantity, is_active FROM products WHERE id = ? FOR UPDATE',
        [item.id]
      );
      const p = rows[0];

      if (!p || Number(p.is_active) !== 1) {
        throw loiNguoiDung(`Sản phẩm "${item.name}" hiện không còn bán!`, 400, 'STOCK');
      }

      if (p.stock_quantity <= 0) {
        throw loiNguoiDung(`Sản phẩm "${p.name}" đã hết hàng!`, 400, 'STOCK');
      }

      if (qty > p.stock_quantity) {
        throw loiNguoiDung(
          `Sản phẩm "${p.name}" chỉ còn ${p.stock_quantity} sản phẩm, bạn đang đặt ${qty}!`,
          400,
          'STOCK'
        );
      }

      // Trừ kho ngay trong vòng lặp (nếu giỏ có 2 dòng cùng 1 sản phẩm vẫn đúng)
      await conn.query(
        'UPDATE products SET stock_quantity = stock_quantity - ? WHERE id = ?',
        [qty, p.id]
      );

      subtotal += Number(p.price) * qty;
      lines.push({ product: p, qty });
    }

    const totalAmount = subtotal + shippingFee;
    const orderCode = 'ORD' + Date.now().toString().slice(-9);

    const [orderResult] = await conn.query(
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
        chuanHoaSDT(receiver_phone),
        shipping_address,
        note || null
      ]
    );

    const orderId = orderResult.insertId;

    for (const line of lines) {
      await conn.query(
        `INSERT INTO order_items
        (order_id, product_id, product_name, unit_price, quantity)
        VALUES (?, ?, ?, ?, ?)`,
        [orderId, line.product.id, line.product.name, line.product.price, line.qty]
      );
    }

    await conn.commit();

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
    await conn.rollback();

    res.status(error.status || 500).json({
      success: false,
      code: error.code || null,
      message: error.message
    });
  } finally {
    conn.release();
  }
});

// ========================================
// 5. KHÁCH TỰ HỦY ĐƠN (CHỈ KHI ĐƠN CÒN "CHỜ XÁC NHẬN")
// ========================================

router.put('/:id/cancel', async (req, res) => {
  const { user_id } = req.body;
  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();

    const [rows] = await conn.query(
      'SELECT * FROM orders WHERE id = ? FOR UPDATE',
      [req.params.id]
    );
    const order = rows[0];

    if (!order) {
      throw loiNguoiDung('Không tìm thấy đơn hàng!', 404);
    }

    // Chỉ chủ đơn mới được hủy
    if (!user_id || Number(order.user_id) !== Number(user_id)) {
      throw loiNguoiDung('Bạn không có quyền hủy đơn hàng này!', 403);
    }

    if (order.status === 'cancelled') {
      throw loiNguoiDung('Đơn hàng này đã được hủy trước đó!');
    }

    if (order.status !== 'pending') {
      throw loiNguoiDung(
        'Đơn hàng đã được cửa hàng xác nhận nên không thể tự hủy. Vui lòng liên hệ cửa hàng!'
      );
    }

    if (order.payment_status === 'paid') {
      throw loiNguoiDung(
        'Đơn hàng đã thanh toán nên không thể tự hủy. Vui lòng liên hệ cửa hàng để được hoàn tiền!'
      );
    }

    await traLaiTonKho(conn, order.id);

    await conn.query(
      "UPDATE orders SET status = 'cancelled' WHERE id = ?",
      [order.id]
    );

    await conn.commit();

    res.json({
      success: true,
      message: 'Đã hủy đơn hàng thành công!'
    });

  } catch (error) {
    await conn.rollback();

    res.status(error.status || 500).json({
      success: false,
      message: error.message
    });
  } finally {
    conn.release();
  }
});

// ========================================
// 6. ADMIN CẬP NHẬT TRẠNG THÁI ĐƠN HÀNG & THANH TOÁN
// ========================================

const TRANG_THAI_HOP_LE = ['pending', 'confirmed', 'shipping', 'completed', 'cancelled'];

router.put('/:id/status', async (req, res) => {
  const { status, payment_status } = req.body;

  if (!TRANG_THAI_HOP_LE.includes(status)) {
    return res.status(400).json({
      success: false,
      message: 'Trạng thái đơn hàng không hợp lệ!'
    });
  }

  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();

    const [rows] = await conn.query(
      'SELECT status FROM orders WHERE id = ? FOR UPDATE',
      [req.params.id]
    );
    const order = rows[0];

    if (!order) {
      throw loiNguoiDung('Không tìm thấy đơn hàng!', 404);
    }

    // Đơn đã hủy thì không mở lại (vì kho đã được trả)
    if (order.status === 'cancelled' && status !== 'cancelled') {
      throw loiNguoiDung('Đơn hàng đã hủy, không thể mở lại!');
    }

    // Admin chuyển sang "Đã hủy" thì cũng trả hàng về kho
    if (order.status !== 'cancelled' && status === 'cancelled') {
      await traLaiTonKho(conn, req.params.id);
    }

    await conn.query(
      'UPDATE orders SET status = ?, payment_status = ? WHERE id = ?',
      [status, payment_status, req.params.id]
    );

    await conn.commit();

    res.json({
      success: true,
      message: 'Cập nhật trạng thái thành công'
    });

  } catch (error) {
    await conn.rollback();

    res.status(error.status || 500).json({
      success: false,
      message: error.message
    });
  } finally {
    conn.release();
  }
});

// ========================================
// 7. ADMIN XÓA ĐƠN HÀNG
// ========================================

router.delete('/:id', async (req, res) => {
  const conn = await db.getConnection();

  try {
    await conn.beginTransaction();

    const [rows] = await conn.query(
      'SELECT status FROM orders WHERE id = ? FOR UPDATE',
      [req.params.id]
    );
    const order = rows[0];

    if (!order) {
      throw loiNguoiDung('Không tìm thấy đơn hàng!', 404);
    }

    // Đơn chưa hủy thì trả hàng về kho trước khi xóa
    if (order.status !== 'cancelled') {
      await traLaiTonKho(conn, req.params.id);
    }

    await conn.query('DELETE FROM order_items WHERE order_id = ?', [req.params.id]);
    await conn.query('DELETE FROM orders WHERE id = ?', [req.params.id]);

    await conn.commit();

    res.json({ success: true, message: 'Đã xóa đơn hàng!' });

  } catch (error) {
    await conn.rollback();

    res.status(error.status || 500).json({
      success: false,
      message: error.message
    });
  } finally {
    conn.release();
  }
});

// ========================================
// 8. ADMIN LƯU GHI CHÚ NỘI BỘ (cần cột admin_note trong bảng orders)
// ========================================

router.put('/:id/admin-note', async (req, res) => {
  const { admin_note } = req.body;

  try {
    const [result] = await db.query(
      'UPDATE orders SET admin_note = ? WHERE id = ?',
      [admin_note || null, req.params.id]
    );

    if (result.affectedRows === 0) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy đơn hàng!' });
    }

    res.json({ success: true, message: 'Đã lưu ghi chú!' });

  } catch (error) {
    res.status(500).json({ success: false, message: error.message });
  }
});

module.exports = router;