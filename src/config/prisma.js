// Prisma client singleton — the only module that touches the DB driver.
const { PrismaClient } = require('@prisma/client');

const prisma = new PrismaClient();

module.exports = prisma;
