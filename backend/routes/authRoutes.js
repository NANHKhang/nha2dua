const express = require('express');
const router = express.Router();
const db = require('../config/db');
const bcrypt = require('bcryptjs');
const { OAuth2Client } = require('google-auth-library');

// Khởi tạo Google Client
const googleClient = new OAuth2Client(
  process.env.GOOGLE_CLIENT_ID
);

// Kiểm tra mật khẩu có phải dạng bcrypt hay không
function isBcryptHash(password) {
  return /^\$2[aby]\$/.test(password || '');
}

// =====================================================
// 1. ĐĂNG KÝ TÀI KHOẢN KHÔNG CẦN OTP
// POST /api/auth/register
// =====================================================
router.post('/register', async (req, res) => {
  const { email, password, full_name, phone } = req.body;

  if (!email || !password || !full_name) {
    return res.status(400).json({
      success: false,
      message: 'Vui lòng nhập đầy đủ họ tên, email và mật khẩu!'
    });
  }

  const cleanEmail = email.trim().toLowerCase();
  const cleanName = full_name.trim();
  const cleanPhone = phone ? phone.replace(/[\s.\-()]/g, '') : null;

  if (cleanPhone && !/^(0|\+84)(3|5|7|8|9)\d{8}$/.test(cleanPhone)) {
    return res.status(400).json({
      success: false,
      message: 'Số điện thoại không hợp lệ! Vui lòng nhập 10 số, bắt đầu bằng 03, 05, 07, 08 hoặc 09.'
    });
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return res.status(400).json({
      success: false,
      message: 'Địa chỉ email không hợp lệ!'
    });
  }

  if (password.length < 8) {
    return res.status(400).json({
      success: false,
      message: 'Mật khẩu phải có ít nhất 8 ký tự!'
    });
  }

  try {
    // Kiểm tra email đã tồn tại chưa
    const [users] = await db.query(
      'SELECT id FROM users WHERE email = ?',
      [cleanEmail]
    );

    if (users.length > 0) {
      return res.status(400).json({
        success: false,
        message: 'Email này đã được đăng ký!'
      });
    }

    // Mã hóa mật khẩu
    const passwordHash = await bcrypt.hash(password, 12);

    // Thêm tài khoản mới
    const [result] = await db.query(
      `INSERT INTO users
       (role_id, email, password_hash, full_name, phone)
       VALUES (1, ?, ?, ?, ?)`,
      [cleanEmail, passwordHash, cleanName, cleanPhone]
    );

    return res.status(201).json({
      success: true,
      message: 'Đăng ký tài khoản thành công!',
      user: {
        id: result.insertId,
        email: cleanEmail,
        full_name: cleanName,
        phone: cleanPhone || '',
        role_id: 1,
        role_name: 'customer'
      }
    });

  } catch (error) {
    console.error('REGISTER ERROR:', error.code, error.message);

    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(400).json({
        success: false,
        message: 'Email này đã được đăng ký!'
      });
    }

    return res.status(500).json({
      success: false,
      message: 'Có lỗi xảy ra khi đăng ký tài khoản!'
    });
  }
});

// =====================================================
// 2. ĐĂNG NHẬP BẰNG EMAIL VÀ MẬT KHẨU
// POST /api/auth/login
// =====================================================
router.post('/login', async (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({
      success: false,
      message: 'Vui lòng nhập đầy đủ email và mật khẩu!'
    });
  }

  try {
    const [rows] = await db.query(`
      SELECT u.id, u.email, u.password_hash, u.full_name,
             u.phone, u.is_active, u.role_id, r.name AS role_name
      FROM users u
      LEFT JOIN roles r ON u.role_id = r.id
      WHERE u.email = ?
    `, [email.trim().toLowerCase()]);

    if (rows.length === 0) {
      return res.status(404).json({
        success: false,
        message: 'Email không tồn tại trong hệ thống!'
      });
    }

    const user = rows[0];

    if (!user.is_active) {
      return res.status(403).json({
        success: false,
        message: 'Tài khoản của bạn đã bị khóa!'
      });
    }

    // Tài khoản chỉ đăng nhập bằng Google
    if (!user.password_hash) {
      return res.status(401).json({
        success: false,
        message: 'Tài khoản này sử dụng đăng nhập Google!'
      });
    }

    let passwordCorrect = false;

    if (isBcryptHash(String(user.password_hash))) {
      passwordCorrect = await bcrypt.compare(
        password,
        user.password_hash
      );
    } else {
      // Hỗ trợ tài khoản cũ lưu mật khẩu dạng chữ thường
      passwordCorrect =
        String(user.password_hash).trim() === String(password).trim();

      // Đăng nhập thành công thì chuyển mật khẩu sang bcrypt
      if (passwordCorrect) {
        const newHash = await bcrypt.hash(password, 12);

        await db.query(
          'UPDATE users SET password_hash = ? WHERE id = ?',
          [newHash, user.id]
        );
      }
    }

    if (!passwordCorrect) {
      return res.status(401).json({
        success: false,
        message: 'Mật khẩu không chính xác!'
      });
    }

    delete user.password_hash;

    return res.json({
      success: true,
      user
    });

  } catch (error) {
    console.error('LOGIN ERROR:', error.code, error.message);

    return res.status(500).json({
      success: false,
      message: 'Có lỗi xảy ra khi đăng nhập!'
    });
  }
});

// =====================================================
// 3. ĐĂNG NHẬP BẰNG GOOGLE
// POST /api/auth/google
// =====================================================
router.post('/google', async (req, res) => {
  const { credential } = req.body;

  if (!credential) {
    return res.status(400).json({
      success: false,
      message: 'Không tìm thấy Google ID Token!'
    });
  }

  if (!process.env.GOOGLE_CLIENT_ID) {
    return res.status(500).json({
      success: false,
      message: 'Backend chưa cấu hình Google Client ID!'
    });
  }

  try {
    // Xác minh Google ID Token
    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: process.env.GOOGLE_CLIENT_ID
    });

    const payload = ticket.getPayload();

    // Kiểm tra thông tin Google
    if (
      !payload ||
      !payload.sub ||
      !payload.email ||
      payload.email_verified !== true
    ) {
      return res.status(401).json({
        success: false,
        message: 'Tài khoản Google chưa được xác minh!'
      });
    }

    const googleId = payload.sub;
    const email = payload.email.trim().toLowerCase();
    const fullName = (
      payload.name || email.split('@')[0]
    ).trim().substring(0, 120);

    // Kiểm tra tài khoản Google đã liên kết chưa
    const [linkedUsers] = await db.query(`
      SELECT u.id, u.email, u.full_name, u.phone,
             u.is_active, u.role_id, r.name AS role_name
      FROM user_auth_providers p
      INNER JOIN users u ON p.user_id = u.id
      LEFT JOIN roles r ON u.role_id = r.id
      WHERE p.provider = 'google'
        AND p.provider_user_id = ?
    `, [googleId]);

    if (linkedUsers.length > 0) {
      const user = linkedUsers[0];

      if (!user.is_active) {
        return res.status(403).json({
          success: false,
          message: 'Tài khoản của bạn đã bị khóa!'
        });
      }

      return res.json({
        success: true,
        message: 'Đăng nhập Google thành công!',
        user
      });
    }

    // Kiểm tra email đã tồn tại trong hệ thống chưa
    const [existingUsers] = await db.query(`
      SELECT u.id, u.email, u.full_name, u.phone,
             u.is_active, u.role_id, r.name AS role_name
      FROM users u
      LEFT JOIN roles r ON u.role_id = r.id
      WHERE u.email = ?
    `, [email]);

    let user;

    if (existingUsers.length > 0) {
      // Liên kết Google với tài khoản đã có
      user = existingUsers[0];

      if (!user.is_active) {
        return res.status(403).json({
          success: false,
          message: 'Tài khoản của bạn đã bị khóa!'
        });
      }

    } else {
      // Tạo tài khoản mới nếu email chưa tồn tại
      const [result] = await db.query(`
        INSERT INTO users
          (role_id, email, password_hash, full_name)
        VALUES (1, ?, NULL, ?)
      `, [email, fullName]);

      // Lấy thông tin tài khoản vừa tạo
      const [newUsers] = await db.query(`
        SELECT u.id, u.email, u.full_name, u.phone,
               u.is_active, u.role_id, r.name AS role_name
        FROM users u
        LEFT JOIN roles r ON u.role_id = r.id
        WHERE u.id = ?
      `, [result.insertId]);

      user = newUsers[0];
    }

    // Lưu liên kết tài khoản Google
    await db.query(`
      INSERT INTO user_auth_providers
        (user_id, provider, provider_user_id)
      VALUES (?, 'google', ?)
    `, [user.id, googleId]);

    return res.json({
      success: true,
      message: 'Đăng nhập Google thành công!',
      user
    });

  } catch (error) {
    console.error('GOOGLE LOGIN ERROR:', error.code, error.message);

    if (error.code === 'ER_DUP_ENTRY') {
      return res.status(409).json({
        success: false,
        message: 'Tài khoản Google đã được liên kết!'
      });
    }

    return res.status(401).json({
      success: false,
      message: 'Đăng nhập Google thất bại. Vui lòng thử lại!'
    });
  }
});

// =====================================================
// 4. CẬP NHẬT HỒ SƠ KHÁCH HÀNG
// PUT /api/auth/profile/:id
// =====================================================
router.put('/profile/:id', async (req, res) => {
  const { full_name, phone } = req.body;

  if (!full_name || !full_name.trim()) {
    return res.status(400).json({
      success: false,
      message: 'Họ tên không được để trống!'
    });
  }

  const cleanPhone = phone ? String(phone).replace(/[\s.\-()]/g, '') : null;

  if (cleanPhone && !/^(0|\+84)(3|5|7|8|9)\d{8}$/.test(cleanPhone)) {
    return res.status(400).json({
      success: false,
      message: 'Số điện thoại không hợp lệ! Vui lòng nhập 10 số, bắt đầu bằng 03, 05, 07, 08 hoặc 09.'
    });
  }

  try {
    await db.query(
      'UPDATE users SET full_name = ?, phone = ? WHERE id = ?',
      [
        full_name.trim(),
        cleanPhone,
        req.params.id
      ]
    );

    return res.json({
      success: true,
      message: 'Cập nhật hồ sơ thành công!'
    });

  } catch (error) {
    console.error('PROFILE ERROR:', error.code, error.message);

    return res.status(500).json({
      success: false,
      message: 'Có lỗi xảy ra khi cập nhật hồ sơ!'
    });
  }
});

module.exports = router;