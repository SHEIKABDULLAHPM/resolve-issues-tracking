const { mongoose } = require('../config/database');

const getHealth = async (req, res, next) => {
  const state = mongoose.connection.readyState;
  const stateMap = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  res.json({
    success: true,
    data: {
      status: 'ok',
      uptime: Math.floor(process.uptime()),
      environment: process.env.NODE_ENV || 'development',
      mongodb: stateMap[state] || 'unknown',
      timestamp: new Date().toISOString(),
    },
  });
};

module.exports = { getHealth };
