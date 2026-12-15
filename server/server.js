require('dotenv').config();
const env = require('./src/config/env');
const app = require('./app');
const { connectDB, closeDB } = require('./src/config/database');

connectDB();

const PORT = env.PORT || 3000;

process.on('SIGTERM', () => {
  closeDB();
  process.exit(0);
});

process.on('SIGINT', () => {
  closeDB();
  process.exit(0);
});

process.on('SIGQUIT', () => {
  closeDB();
  process.exit(0);
});

app.listen(PORT, () => {
  console.log(`Server starting up...`);
  console.log(`Environment: ${env.NODE_ENV}`);
  // Deliberately do not log MONGO_URI: it contains credentials.
  console.log(`Port: ${PORT}`);
});
