const bcrypt = require('bcryptjs');
const pool = require('../config/db');
const { generateTokens, verifyRefresh } = require('../utils/jwt');

const register = async (req, res) => {
  const { name, email, password, role = 'user' } = req.body;
  if (!name || !email || !password) return res.status(400).json({ error: 'All fields required' });
  try {
    const exists = await pool.query('SELECT id FROM users WHERE email=$1', [email]);
    if (exists.rows.length) return res.status(409).json({ error: 'Email already registered' });
    const hash = await bcrypt.hash(password, 10);
    const { rows } = await pool.query(
      'INSERT INTO users (name,email,password_hash,role) VALUES ($1,$2,$3,$4) RETURNING id,name,email,role',
      [name, email, hash, role]
    );
    const tokens = generateTokens(rows[0].id, rows[0].role);
    res.status(201).json({ user: rows[0], ...tokens });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};

const login = async (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });
  try {
    const { rows } = await pool.query('SELECT * FROM users WHERE email=$1 AND is_active=true', [email]);
    if (!rows.length) return res.status(401).json({ error: 'Invalid credentials' });
    const valid = await bcrypt.compare(password, rows[0].password_hash);
    if (!valid) return res.status(401).json({ error: 'Invalid credentials' });
    await pool.query('UPDATE users SET last_login=NOW() WHERE id=$1', [rows[0].id]);
    const { password_hash, ...user } = rows[0];
    const tokens = generateTokens(user.id, user.role);
    res.json({ user, ...tokens });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};

const refresh = (req, res) => {
  const { token } = req.body;
  if (!token) return res.status(400).json({ error: 'Refresh token required' });
  try {
    const { userId } = verifyRefresh(token);
    pool.query('SELECT id,role FROM users WHERE id=$1', [userId]).then(({ rows }) => {
      if (!rows.length) return res.status(401).json({ error: 'User not found' });
      const tokens = generateTokens(rows[0].id, rows[0].role);
      res.json(tokens);
    });
  } catch {
    res.status(401).json({ error: 'Invalid refresh token' });
  }
};

const me = async (req, res) => {
  try {
    const { rows } = await pool.query(
      'SELECT id,name,email,role,avatar_url,last_login,created_at FROM users WHERE id=$1',
      [req.user.userId]
    );
    if (!rows.length) return res.status(404).json({ error: 'User not found' });
    res.json(rows[0]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};

module.exports = { register, login, refresh, me };
