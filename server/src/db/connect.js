import mongoose from 'mongoose';
import { env } from '../config/env.js';
import { makeLogger } from '../utils/logger.js';

const log = makeLogger('mongo');

export async function connectDb() {
  mongoose.set('strictQuery', true);
  try {
    await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 5000 });
    log.ok(`connected to ${mongoose.connection.name}`);
    return true;
  } catch (err) {
    log.error('could not connect', { uri: env.mongoUri, reason: err.message });
    log.warn('is the MongoDB service running? try:  Get-Service *mongo*');
    return false;
  }
}

export async function disconnectDb() {
  await mongoose.connection.close();
}
