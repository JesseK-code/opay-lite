const express = require('express');
const sqlite3 = require('sqlite3').verbose();
const bcrypt = require('bcrypt');
const jwt = require('jwt-simple');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const SECRET_KEY = 'opay_lite_super_secret_key';

// Middleware
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Database Setup
const db = new sqlite3.Database('./opay.db', (err) => {
    if (err) console.error('Database connection error:', err);
    else console.log('Connected to SQLite Database.');
});

// Create Database Tables
db.serialize(() => {
    db.run(`CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT,
        phone TEXT UNIQUE,
        password TEXT,
        balance REAL DEFAULT 1000.00
    )`);

    db.run(`CREATE TABLE IF NOT EXISTS transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER,
        type TEXT,
        amount REAL,
        description TEXT,
        timestamp DATETIME DEFAULT CURRENT_TIMESTAMP
    )`);
});

// Authentication Middleware
const authenticateToken = (req, res, next) => {
    const authHeader = req.headers['authorization'];
    const token = authHeader && authHeader.split(' ')[1];
    if (!token) return res.status(401).json({ message: 'Unauthorized access' });

    try {
        const decoded = jwt.decode(token, SECRET_KEY);
        req.userId = decoded.id;
        next();
    } catch (err) {
        return res.status(403).json({ message: 'Invalid or expired session' });
    }
};

// 1. User Registration
app.post('/api/register', async (req, res) => {
    const { name, phone, password } = req.body;
    if (!name || !phone || !password) return res.status(400).json({ message: 'All fields are required' });

    try {
        const hashedPassword = await bcrypt.hash(password, 10);
        db.run(`INSERT INTO users (name, phone, password) VALUES (?, ?, ?)`, [name, phone, hashedPassword], function (err) {
            if (err) return res.status(400).json({ message: 'Phone number already registered' });
            
            // Initial Welcome Bonus Transaction
            db.run(`INSERT INTO transactions (user_id, type, amount, description) VALUES (?, 'credit', 1000, 'Welcome Account Bonus')`, [this.lastID]);
            res.json({ message: 'Account created successfully! Please login.' });
        });
    } catch (err) {
        res.status(500).json({ message: 'Server error' });
    }
});

// 2. User Login
app.post('/api/login', (req, res) => {
    const { phone, password } = req.body;
    db.get(`SELECT * FROM users WHERE phone = ?`, [phone], async (err, user) => {
        if (err || !user) return res.status(400).json({ message: 'User not found' });

        const validPassword = await bcrypt.compare(password, user.password);
        if (!validPassword) return res.status(400).json({ message: 'Incorrect password' });

        const token = jwt.encode({ id: user.id }, SECRET_KEY);
        res.json({ token, message: 'Login successful' });
    });
});

// 3. Fetch User Profile, Balance & Full Transaction Ledger
app.get('/api/user/data', authenticateToken, (req, res) => {
    db.get(`SELECT id, name, phone, balance FROM users WHERE id = ?`, [req.userId], (err, user) => {
        if (err || !user) return res.status(404).json({ message: 'User not found' });

        db.all(`SELECT type, amount, description, timestamp FROM transactions WHERE user_id = ? ORDER BY id DESC`, [req.userId], (err, transactions) => {
            res.json({ user, transactions: transactions || [] });
        });
    });
});

// 4. Dedicated Utility & Services Action Endpoint (Records history with service descriptions)
app.post('/api/utility/pay', authenticateToken, (req, res) => {
    const { serviceName, target, amount } = req.body;
    const numAmount = parseFloat(amount);

    if (!target || target.trim() === '') return res.status(400).json({ message: 'Recipient details required' });
    if (!numAmount || numAmount <= 0) return res.status(400).json({ message: 'Invalid payment amount' });

    db.get(`SELECT balance FROM users WHERE id = ?`, [req.userId], (err, user) => {
        if (err || !user) return res.status(404).json({ message: 'User not found' });
        if (user.balance < numAmount) return res.status(400).json({ message: 'Insufficient funds balance' });

        const newBalance = user.balance - numAmount;
        const description = `${serviceName} (${target})`;

        db.run(`UPDATE users SET balance = ? WHERE id = ?`, [newBalance, req.userId], (err) => {
            if (err) return res.status(500).json({ message: 'Payment failed' });

            db.run(`INSERT INTO transactions (user_id, type, amount, description) VALUES (?, 'debit', ?, ?)`, 
                [req.userId, numAmount, description], 
                (err) => {
                    if (err) return res.status(500).json({ message: 'Failed to record transaction' });
                    res.json({ message: `${serviceName} transaction successful!`, newBalance });
                }
            );
        });
    });
});

// 5. General Wallet Actions (Add/Withdraw)
app.post('/api/wallet/action', authenticateToken, (req, res) => {
    const { action, amount, label } = req.body;
    const numAmount = parseFloat(amount);

    if (!numAmount || numAmount <= 0) return res.status(400).json({ message: 'Invalid amount' });

    db.get(`SELECT balance FROM users WHERE id = ?`, [req.userId], (err, user) => {
        if (err || !user) return res.status(404).json({ message: 'User not found' });

        let newBalance = user.balance;
        let type = 'credit';
        let desc = label || (action === 'add' ? 'Added Funds to Wallet' : 'Cash Withdrawal');

        if (action === 'add') {
            newBalance += numAmount;
        } else if (action === 'withdraw') {
            if (user.balance < numAmount) return res.status(400).json({ message: 'Insufficient wallet balance' });
            newBalance -= numAmount;
            type = 'debit';
        } else {
            return res.status(400).json({ message: 'Invalid wallet action' });
        }

        db.run(`UPDATE users SET balance = ? WHERE id = ?`, [newBalance, req.userId], (err) => {
            if (err) return res.status(500).json({ message: 'Database error' });

            db.run(`INSERT INTO transactions (user_id, type, amount, description) VALUES (?, ?, ?, ?)`, 
                [req.userId, type, numAmount, desc], 
                (err) => {
                    res.json({ message: 'Transaction processed successfully!', newBalance });
                }
            );
        });
    });
});

// 6. Direct Peer-to-Peer Transfer
app.post('/api/transfer', authenticateToken, (req, res) => {
    const { recipientPhone, amount } = req.body;
    const numAmount = parseFloat(amount);

    if (!recipientPhone) return res.status(400).json({ message: 'Recipient phone required' });
    if (!numAmount || numAmount <= 0) return res.status(400).json({ message: 'Invalid transfer amount' });

    db.get(`SELECT * FROM users WHERE id = ?`, [req.userId], (err, sender) => {
        if (sender.balance < numAmount) return res.status(400).json({ message: 'Insufficient balance' });

        db.get(`SELECT * FROM users WHERE phone = ?`, [recipientPhone], (err, recipient) => {
            if (err || !recipient) return res.status(404).json({ message: 'Recipient OPay account not found' });
            if (recipient.id === sender.id) return res.status(400).json({ message: 'Cannot transfer money to yourself' });

            // Deduct Sender
            db.run(`UPDATE users SET balance = balance - ? WHERE id = ?`, [numAmount, sender.id]);
            db.run(`INSERT INTO transactions (user_id, type, amount, description) VALUES (?, 'debit', ?, ?)`, 
                [sender.id, numAmount, `Transfer to ${recipient.name} (${recipient.phone})`]);

            // Credit Recipient
            db.run(`UPDATE users SET balance = balance + ? WHERE id = ?`, [numAmount, recipient.id]);
            db.run(`INSERT INTO transactions (user_id, type, amount, description) VALUES (?, 'credit', ?, ?)`, 
                [recipient.id, numAmount, `Received from ${sender.name} (${sender.phone})`]);

            res.json({ message: `Transfer of ₦${numAmount.toFixed(2)} to ${recipient.name} successful!` });
        });
    });
});

app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));