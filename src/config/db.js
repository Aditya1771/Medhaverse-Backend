const mongoose = require("mongoose");

async function main() {
  const options = {
    maxPoolSize: 50,              // Limit concurrent connection sockets
    minPoolSize: 10,              // Keep warm connections ready for low latency
    serverSelectionTimeoutMS: 5000, // Timeout fast if DB is down instead of hanging
    socketTimeoutMS: 45000,       // Close sockets after 45 seconds of inactivity
    heartbeatFrequencyMS: 10000   // Healthcheck every 10 seconds
  };

  mongoose.connection.on("connected", () => {
    console.log("[MongoDB] Connection pool established successfully");
  });

  mongoose.connection.on("error", (err) => {
    console.error("[MongoDB Error]:", err.message);
  });

  mongoose.connection.on("disconnected", () => {
    console.warn("[MongoDB Warn]: Connection disconnected. Attempting reconnect...");
  });

  await mongoose.connect(process.env.DB_CONNECT_STRING, options);
}

module.exports = main;
