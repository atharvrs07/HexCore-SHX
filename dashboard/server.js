require('dotenv').config({ path: require('path').join(__dirname, '../.env') });
const express = require('express');
const session = require('express-session');
const path    = require('path');

const app  = express();
const PORT = process.env.PORT || process.env.DASHBOARD_PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

app.use(session({
  secret:            process.env.SESSION_SECRET || 'hexcore-secret',
  resave:            false,
  saveUninitialized: false,
  cookie:            { maxAge: 24 * 60 * 60 * 1000 },
}));

app.use('/auth', require('./routes/auth'));
app.use('/api',  require('./routes/api'));

app.listen(PORT, () => {
  console.log(`\n🌐  Dashboard → http://localhost:${PORT}\n`);
});
