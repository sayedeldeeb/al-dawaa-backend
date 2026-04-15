const Joi = require('joi');

/**
 * Validate request body against a Joi schema
 * @param {Joi.Schema} schema
 */
function validateBody(schema) {
  return (req, res, next) => {
    const { error, value } = schema.validate(req.body, { abortEarly: false, stripUnknown: true });
    if (error) {
      return res.status(400).json({
        success: false,
        message: error.details.map(d => d.message).join('; '),
      });
    }
    req.body = value;
    next();
  };
}

// ── Schemas ────────────────────────────────────────────────────
const schemas = {
  login: Joi.object({
    username: Joi.string().min(2).max(50).required(),
    password: Joi.string().min(4).max(100).required(),
  }),

  createUser: Joi.object({
    username:   Joi.string().min(2).max(50).required(),
    password:   Joi.string().min(6).max(100).required(),
    fullName:   Joi.string().max(100).allow('').default(''),
    fullNameAr: Joi.string().max(100).allow('').default(''),
    role:       Joi.string().valid('admin', 'manager', 'viewer').default('viewer'),
  }),

  updateUser: Joi.object({
    username:   Joi.string().min(2).max(50),
    password:   Joi.string().min(6).max(100),
    fullName:   Joi.string().max(100).allow(''),
    fullNameAr: Joi.string().max(100).allow(''),
    role:       Joi.string().valid('admin', 'manager', 'viewer'),
    isActive:   Joi.boolean(),
  }),

  createProject: Joi.object({
    id:      Joi.string().max(50),
    nameEn:  Joi.string().min(1).max(100).required(),
    nameAr:  Joi.string().min(1).max(100).required(),
    icon:    Joi.string().max(10).default('📊'),
    status:  Joi.string().valid('active', 'inactive', 'archived').default('active'),
    description: Joi.string().max(500).allow('').default(''),
  }),

  addNote: Joi.object({
    content:    Joi.string().min(1).max(2000).required(),
    authorName: Joi.string().max(100).allow('').default(''),
  }),
};

module.exports = { validateBody, schemas };
