const express = require('express');
const bodyParser = require('body-parser');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DB_FILE = path.join(__dirname, 'database.json');

app.use(bodyParser.json());
app.use(express.static(path.join(__dirname, 'public')));

function loadDatabase() {
  try {
    if (fs.existsSync(DB_FILE)) {
      const data = fs.readFileSync(DB_FILE, 'utf8');
      return JSON.parse(data);
    }
  } catch (e) {
    console.error('Error reading database:', e);
  }
  return {};
}

function saveDatabase(db) {
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2), 'utf8');
  } catch (e) {
    console.error('Error saving database:', e);
  }
}

app.post('/api/auth', (req, res) => {
  let { name, phone, pin } = req.body;
  if (!phone) {
    return res.status(400).json({ error: 'Phone number is required' });
  }

  phone = phone.trim();
  name = name ? name.trim() : 'Jesse';

  let db = loadDatabase();

  if (!db[phone]) {
    db[phone] = {
      name: name,
      accountNumber: phone,
      pin: pin || '123456',
      balance: 4092.14,
      history: [
        { title: 'OWealth Interest Earned', amount: 1.40, type: 'credit', date: 'Today, 12:00 PM' }
      ]
    };
    saveDatabase(db);
  } else {
    if (name) {
      db[phone].name = name;
      saveDatabase(db);
    }
  }

  const user = db[phone];
  res.json({
    success: true,
    user: {
      name: user.name,
      accountNumber: user.accountNumber,
      balance: user.balance
    },
    history: user.history
  });
});

app.post('/api/transaction', (req, res) => {
  const { accountNumber, amount, title, type, recipientPhone } = req.body;
  let db = loadDatabase();

  if (!db[accountNumber]) {
    return res.status(404).json({ error: 'Sender account not found' });
  }

  const sender = db[accountNumber];
  const numAmount = parseFloat(amount);

  if (type === 'debit') {
    if (sender.balance < numAmount) {
      return res.status(400).json({ error: 'Insufficient balance' });
    }
    sender.balance -= numAmount;
  } else {
    sender.balance += numAmount;
  }

  sender.history.unshift({
    title: title || 'Wallet Transaction',
    amount: numAmount,
    type: type || 'debit',
    date: 'Just now'
  });

  if (recipientPhone) {
    const cleanRecipientPhone = recipientPhone.trim();
    if (db[cleanRecipientPhone]) {
      db[cleanRecipientPhone].balance += numAmount;
      db[cleanRecipientPhone].history.unshift({
        title: `Transfer from ${sender.name} (${sender.accountNumber})`,
        amount: numAmount,
        type: 'credit',
        date: 'Just now'
      });
    } else {
      db[cleanRecipientPhone] = {
        name: 'OPay User',
        accountNumber: cleanRecipientPhone,
        pin: '123456',
        balance: 4092.14 + numAmount,
        history: [
          {
            title: `Transfer from ${sender.name} (${sender.accountNumber})`,
            amount: numAmount,
            type: 'credit',
            date: 'Just now'
          },
          { title: 'OWealth Interest Earned', amount: 1.40, type: 'credit', date: 'Today, 12:00 PM' }
        ]
      };
    }
  }

  saveDatabase(db);

  res.json({
    success: true,
    balance: sender.balance,
    history: sender.history
  });
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});