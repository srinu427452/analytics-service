// src/common/validation.js
// Joi validation schemas for ingestion payload and reporting query params.
const Joi = require('joi');

const eventSchema = Joi.object({
  site_id: Joi.string().trim().required(),
  event_type: Joi.string().trim().required(),
  path: Joi.string().trim().allow('', null).default(null),
  user_id: Joi.string().trim().allow('', null).default(null),
  timestamp: Joi.string().isoDate().required() // e.g., 2025-11-12T19:30:01Z
}).required();

const statsQuerySchema = Joi.object({
  site_id: Joi.string().trim().required(),
  date: Joi.date().iso().optional()
});

module.exports = {
  eventSchema,
  statsQuerySchema
};
