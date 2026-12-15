const mongoose = require('mongoose');

const connectDB = async () => {
  try {
    const env = require('./env');
    await mongoose.connect(env.MONGO_URI, {
      serverSelectionTimeoutMS: 5000,
      socketTimeoutMS: 45000,
    });
    console.log(`MongoDB connected (readyState=${mongoose.connection.readyState})`);
  } catch (err) {
    console.error(`Failed to connect to MongoDB: ${err.message}`);
    process.exit(1);
  }
};

const closeDB = async () => {
  if (mongoose.connection && mongoose.connection.isOpen) {
    await mongoose.connection.close();
    console.log('MongoDB connection closed');
  }
};

module.exports = { mongoose, connectDB, closeDB };
