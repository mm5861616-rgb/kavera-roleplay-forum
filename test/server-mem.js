'use strict';

/* Nur für lokale Tests: Server mit In-Memory-Postgres (pg-mem) statt DATABASE_URL */
const { newDb } = require('pg-mem');
const db = require('../lib/db');

const memory = newDb({ autoCreateForeignKeyIndices: true });
const { Pool } = memory.adapters.createPg();
db.setPool(new Pool());

require('../server');
