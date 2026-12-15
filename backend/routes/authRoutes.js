
const express = require('express');
const router = express.Router();
const db = require('../config/db');

const nodemailer = require('nodemailer');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');

// Cấu hình Gmail gửi OTP
const transporter = nodemailer.createTransport({
  service: 'gmail',
  auth: {
    user: process.env.GMAIL_USER,
    pass: process.env.GMAIL_APP_PASSWORD
  },
  connectionTimeout: 10000,
  greetingTimeout: 10000,
  socketTimeout: 15000
});

// Mã hóa OTP trước khi lưu database
function hashOTP(email, otp) {
  return crypto
    .createHmac('sha256', process.env.OTP_SECRET)
    .update(`${email}:${otp}`)
    .digest('hex');
}

// Kiểm tra mật khẩu có phải dạng bcrypt hay không
function isBcryptHash(password) {
  return /^\$2[aby]\$/.test(password);
}

// =====================================================
// 1. GỬI MÃ OTP ĐĂNG KÝ
// POST /api/auth/send-otp
// =====================================================
router.post('/send-otp', async (req, res) => {
  const { email, password, full_name, phone } = req.body;

  if (!email || !password || !full_name) {
    return res.status(400).json({
      success: false,
      message: 'Vui lòng nhập đầy đủ họ tên, email và mật khẩu!'
    });
  }

  const cleanEmail = email.trim().toLowerCase();
  const cleanName = full_name.trim();
  const cleanPhone = phone ? phone.trim() : null;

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

  if (!process.env.GMAIL_USER ||
      !process.env.GMAIL_APP_PASSWORD ||
      !process.env.OTP_SECRET) {
    return res.status(500).json({
      success: false,
      message: 'Backend chưa cấu hình đầy đủ thông tin gửi OTP!'
    });
  }

  try {
    // Kiểm tra email đã đăng ký chưa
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

    // Kiểm tra thời gian gửi lại OTP
    const [oldOtps] = await db.query(
      `SELECT TIMESTAMPDIFF(SECOND, last_sent_at, NOW()) AS seconds_since_sent
       FROM email_otps WHERE email = ?`,
      [cleanEmail]
    );

    if (
      oldOtps.length > 0 &&
      Number(oldOtps[0].seconds_since_sent) < 60
    ) {
      return res.status(429).json({
        success: false,
        message: 'Vui lòng đợi 60 giây trước khi gửi lại mã OTP!'
      });
    }

    // Tạo OTP gồm 6 chữ số
    const otp = crypto.randomInt(100000, 1000000).toString();
    const otpHash = hashOTP(cleanEmail, otp);

    // Mã hóa mật khẩu trước khi lưu thông tin chờ đăng ký
    const passwordHash = await bcrypt.hash(password, 12);

    // Lưu hoặc cập nhật OTP
    await db.query(
      `INSERT INTO email_otps
       (email, otp_hash, full_name, password_hash, phone,
        expires_at, attempts, last_sent_at)
       VALUES (?, ?, ?, ?, ?, DATE_ADD(NOW(), INTERVAL 5 MINUTE), 0, NOW())
       ON DUPLICATE KEY UPDATE
       otp_hash = VALUES(otp_hash),
       full_name = VALUES(full_name),
       password_hash = VALUES(password_hash),
       phone = VALUES(phone),
       expires_at = VALUES(expires_at),
       attempts = 0,
       last_sent_at = NOW()`,
      [cleanEmail, otpHash, cleanName, passwordHash, cleanPhone]
    );

    try {
      await transporter.sendMail({
        from: {
          name: process.env.GMAIL_FROM_NAME || 'Nha 2 Dua Shop',
          address: process.env.GMAIL_USER
        },
        to: cleanEmail,
        subject: 'Mã xác minh đăng ký tài khoản Nhà 2 Đứa',
        html: `
          <div style="font-family:Arial,sans-serif;max-width:600px;margin:auto">
            <h2>Nhà 2 Đứa</h2>
            <p>Xin chào <b>${cleanName.replace(/[&<>"']/g, '')}</b>,</p>
            <p>Mã OTP xác minh đăng ký tài khoản của bạn là:</p>
            <h1 style="letter-spacing:8px;color:#d97706">${otp}</h1>
            <p>Mã có hiệu lực trong <b>5 phút</b>.</p>
            <p>Không chia sẻ mã này với bất kỳ ai.</p>
          </div>
        `
      });

      console.log('GUI EMAIL OTP THANH CONG');

    } catch (mailError) {
      console.error('SMTP ERROR:', {
        code: mailError.code,
        command: mailError.command,
        responseCode: mailError.responseCode,
        message: mailError.message
      });

      await db.query(
        'DELETE FROM email_otps WHERE email = ? AND otp_hash = ?',
        [cleanEmail, otpHash]
      );

      return res.status(500).json({
        success: false,
        message: 'Không gửi được email OTP. Vui lòng kiểm tra cấu hình Gmail!'
      });
    }

    res.json({
      success: true,
      message: 'Mã OTP đã được gửi đến email của bạn!'
    });

  } catch (error) {
    console.error('SEND OTP ERROR:', {
      code: error.code,
      message: error.message
    });

    return res.status(500).json({
      success: false,
      message: 'Không gửi được mã OTP!'
    });
  }
});

// =====================================================
// 2. XÁC MINH OTP VÀ TẠO TÀI KHOẢN
// POST /api/auth/verify-otp
// =====================================================
router.post('/verify-otp', async (req, res) => {
  const { email, otp } = req.body;

  if (!email || !otp) {
    return res.status(400).json({
      success: false,
      message: 'Vui lòng nhập email và mã OTP!'
    });
  }

  const cleanEmail = email.trim().toLowerCase();
  const cleanOtp = String(otp).trim();

  if (!/^\d{6}$/.test(cleanOtp)) {
    return res.status(400).json({
      success: false,
      message: 'Mã OTP phải gồm 6 chữ số!'
    });
  }

  try {
    const [rows] = await db.query(
      `SELECT *, 
       (expires_at <= NOW()) AS is_expired
       FROM email_otps WHERE email = ?`,
      [cleanEmail]
    );

    if (rows.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Không tìm thấy mã OTP. Vui lòng yêu cầu gửi lại!'
      });
    }

    const pending = rows[0];

    if (Number(pending.is_expired) === 1) {
      await db.query('DELETE FROM email_otps WHERE email = ?', [cleanEmail]);

      return res.status(400).json({
        success: false,
        message: 'Mã OTP đã hết hạn. Vui lòng gửi lại mã mới!'
      });
    }

    if (Number(pending.attempts) >= 5) {
      await db.query('DELETE FROM email_otps WHERE email = ?', [cleanEmail]);

      return res.status(400).json({
        success: false,
        message: 'Bạn đã nhập sai OTP quá số lần cho phép. Vui lòng gửi mã mới!'
      });
    }

    const expectedHash = Buffer.from(pending.otp_hash, 'hex');
    const actualHash = Buffer.from(hashOTP(cleanEmail, cleanOtp), 'hex');

    if (
      expectedHash.length !== actualHash.length ||
      !crypto.timingSafeEqual(expectedHash, actualHash)
    ) {
      await db.query(
        'UPDATE email_otps SET attempts = attempts + 1 WHERE email = ?',
        [cleanEmail]
      );

      return res.status(400).json({
        success: false,
        message: 'Mã OTP không chính xác!'
      });
    }

    // Tạo tài khoản sau khi OTP hợp lệ
    const [result] = await db.query(
      `INSERT INTO users
       (role_id, email, password_hash, full_name, phone)
       VALUES (1, ?, ?, ?, ?)`,
      [
        cleanEmail,
        pending.password_hash,
        pending.full_name,
        pending.phone
      ]
    );

    await db.query('DELETE FROM email_otps WHERE email = ?', [cleanEmail]);

    res.status(201).json({
      success: true,
      message: 'Xác minh email và đăng ký tài khoản thành công!',
      user: {
        id: result.insertId,
        email: cleanEmail,
        full_name: pending.full_name,
        phone: pending.phone || '',
        role_id: 1,
        role_name: 'customer'
      }
    });

  } catch (error) {
    console.error('Lỗi verify OTP:', error);

    if (error.code === 'ER_DUP_ENTRY') {
      await db.query('DELETE FROM email_otps WHERE email = ?', [cleanEmail]);

      return res.status(400).json({
        success: false,
        message: 'Email này đã được đăng ký!'
      });
    }

    res.status(500).json({
      success: false,
      message: 'Có lỗi xảy ra khi xác minh OTP!'
    });
  }
});

// =====================================================
// 3. ĐĂNG KÝ CŨ - KHÔNG CHO PHÉP BỎ QUA OTP
// =====================================================
router.post('/register', async (req, res) => {
  return res.status(400).json({
    success: false,
    message: 'Vui lòng đăng ký bằng email và xác minh OTP!'
  });
});

// =====================================================
// 4. ĐĂNG NHẬP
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

    let passwordCorrect = false;

    if (isBcryptHash(String(user.password_hash))) {
      passwordCorrect = await bcrypt.compare(
        password,
        user.password_hash
      );
    } else {
      // Hỗ trợ tài khoản cũ đang lưu mật khẩu dạng chữ thường
      passwordCorrect =
        String(user.password_hash).trim() === String(password).trim();

      // Đăng nhập thành công thì chuyển mật khẩu cũ sang bcrypt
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

    res.json({
      success: true,
      user
    });

  } catch (error) {
    console.error('Lỗi login:', error);
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

// =====================================================
// 5. CẬP NHẬT HỒ SƠ KHÁCH HÀNG
// PUT /api/auth/profile/:id
// =====================================================
router.put('/profile/:id', async (req, res) => {
  const { full_name, phone } = req.body;

  if (!full_name) {
    return res.status(400).json({
      success: false,
      message: 'Họ tên không được để trống!'
    });
  }

  try {
    await db.query(
      'UPDATE users SET full_name = ?, phone = ? WHERE id = ?',
      [
        full_name.trim(),
        phone ? phone.trim() : null,
        req.params.id
      ]
    );

    res.json({
      success: true,
      message: 'Cập nhật hồ sơ thành công!'
    });

  } catch (error) {
    res.status(500).json({
      success: false,
      message: error.message
    });
  }
});

module.exports = router;
