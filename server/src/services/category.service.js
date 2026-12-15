const Category = require('../models/category.model');
const Issue = require('../models/issue.model');
const ApiError = require('../utils/ApiError');
const activityService = require('./activity.service');
const { withTransaction } = require('../utils/transactions');

/**
 * Category management (Module 5). Mutations are ADMIN-only (enforced in
 * routes + asserted here for defence in depth). Categories are NEVER
 * physically deleted — deactivation via isActive preserves references
 * from historical issues. Duplicate names surface as 409 (unique index).
 */

function assertAdmin(actor) {
  if (String(actor?.role || '').toUpperCase() !== 'ADMIN') {
    throw new ApiError(403, 'Only administrators can manage categories');
  }
}

async function createCategory(actor, { name, description = '' }) {
  assertAdmin(actor);
  const normalized = String(name).trim().toLowerCase();
  const existing = await Category.findOne({ name: normalized });
  if (existing) throw new ApiError(409, 'Category name already exists');
  return withTransaction(async (session) => {
    const [created] = await Category.create(
      [{ name: normalized, description: description ? String(description).trim() : '' }],
      session ? { session } : undefined
    );
    await activityService.recordAudit({
      session, actor: actor.id, action: 'CATEGORY_CREATED',
      targetType: 'Category', targetId: created._id,
      changes: [
        { field: 'name', from: null, to: created.name },
        { field: 'isActive', from: null, to: created.isActive },
      ],
    });
    return created;
  });
}

async function listCategories(actor, { includeInactive = false } = {}) {
  const admin = String(actor?.role || '').toUpperCase() === 'ADMIN';
  const filter = includeInactive && admin ? {} : { isActive: true };
  return Category.find(filter).sort({ name: 1 });
}

async function updateCategory(actor, id, patch = {}) {
  assertAdmin(actor);
  const category = await Category.findById(id);
  if (!category) throw new ApiError(404, 'Category not found');

  const changes = [];
  if (patch.name !== undefined) {
    const normalized = String(patch.name).trim().toLowerCase();
    if (normalized !== category.name) {
      const clash = await Category.findOne({ name: normalized, _id: { $ne: category._id } });
      if (clash) throw new ApiError(409, 'Category name already exists');
      changes.push({ field: 'name', from: category.name, to: normalized });
      category.name = normalized;
    }
  }
  if (patch.description !== undefined) {
    const desc = String(patch.description).trim();
    if (desc !== category.description) {
      changes.push({ field: 'description', from: category.description, to: desc });
      category.description = desc;
    }
  }
  if (!changes.length) return category;

  return withTransaction(async (session) => {
    await category.save({ session });
    await activityService.recordAudit({
      session, actor: actor.id, action: 'CATEGORY_UPDATED',
      targetType: 'Category', targetId: category._id, changes,
    });
    return category;
  });
}

async function setCategoryActive(actor, id, isActive) {
  assertAdmin(actor);
  if (typeof isActive !== 'boolean') throw new ApiError(400, 'isActive must be a boolean');
  const category = await Category.findById(id);
  if (!category) throw new ApiError(404, 'Category not found');
  if (category.isActive === isActive) {
    return { category, referencingIssues: await Issue.countDocuments({ category: category._id }) };
  }
  const referencingIssues = await Issue.countDocuments({ category: category._id });
  return withTransaction(async (session) => {
    const from = category.isActive;
    category.isActive = isActive;
    await category.save({ session });
    await activityService.recordAudit({
      session, actor: actor.id, action: 'CATEGORY_STATUS_CHANGED',
      targetType: 'Category', targetId: category._id,
      changes: [{ field: 'isActive', from, to: isActive }],
      details: isActive ? 'Category activated' : `Category deactivated (${referencingIssues} issue(s) reference it; references preserved)`,
    });
    return { category, referencingIssues };
  });
}

module.exports = { createCategory, listCategories, updateCategory, setCategoryActive, assertAdmin };
