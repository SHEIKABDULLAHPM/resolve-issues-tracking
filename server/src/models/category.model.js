const mongoose = require('mongoose');

const normalizeName = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : value);

const categorySchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Category name is required'],
      unique: true,
      trim: true,
      lowercase: true,
      minlength: [2, 'Category name must be at least 2 characters'],
      maxlength: [80, 'Category name must be at most 80 characters'],
      set: normalizeName,
    },
    description: { type: String, trim: true, maxlength: 500, default: '' },
    // Deactivation is soft: categories are never physically deleted, so
    // historical issues keep valid references. Inactive categories cannot
    // be selected for new issues (enforced in issue/category services).
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

const Category = mongoose.models.Category || mongoose.model('Category', categorySchema);

module.exports = Category;
module.exports.normalizeName = normalizeName;
