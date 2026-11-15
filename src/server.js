// src/server.js
const express = require('express');
const dotenv = require('dotenv');
const cors = require('cors');
const helmet = require('helmet');

// Load environment variables
dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;

// Middleware
app.use(helmet()); // Adds security headers
app.use(cors()); // Enables Cross-Origin Resource Sharing
app.use(express.json()); // Parses incoming JSON requests

// Health Check Endpoint
app.get('/api/health', (req, res) => {
    res.status(200).json({
        status: 'success',
        message: 'Cloud Cost Optimizer API is running.',
        timestamp: new Date().toISOString()
    });
});

// Modular API routes (auth, scan, resources, recommendations, summary)
app.use('/api', require('./routes'));

// Central error handler — keeps controllers clean.
// Prisma/AWS errors bubble up via `next(err)` in each route.
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, _next) => {
    const status = err.status || err.$metadata?.httpStatusCode || 500;
    const body = {
        error: err.name || 'InternalServerError',
        message: err.message || 'Unexpected error',
    };
    if (process.env.NODE_ENV !== 'production') body.stack = err.stack;
    console.error('[api]', status, err.name, err.message);
    res.status(status).json(body);
});

// Start the server
app.listen(PORT, () => {
    console.log(`Server running in ${process.env.NODE_ENV} mode on port ${PORT}`);
});
