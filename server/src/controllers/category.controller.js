const categoryService = require('../services/category.service');

const listCategories = async (req, res, next) => {
  try {
    const data = await categoryService.listCategories(req.user, { includeInactive: false });
    return res.json({ success: true, data });
  } catch (err) { return next(err); }
};

const listAllCategories = async (req, res, next) => {
  try {
    const data = await categoryService.listCategories(req.user, { includeInactive: true });
    return res.json({ success: true, data });
  } catch (err) { return next(err); }
};

const createCategory = async (req, res, next) => {
  try {
    const category = await categoryService.createCategory(req.user, {
      name: req.body?.name, description: req.body?.description ?? '',
    });
    return res.status(201).json({ success: true, data: category });
  } catch (err) { return next(err); }
};

const updateCategory = async (req, res, next) => {
  try {
    const patch = {};
    if (req.body?.name !== undefined) patch.name = req.body.name;
    if (req.body?.description !== undefined) patch.description = req.body.description;
    const category = await categoryService.updateCategory(req.user, req.params.id, patch);
    return res.json({ success: true, data: category });
  } catch (err) { return next(err); }
};

const setCategoryStatus = async (req, res, next) => {
  try {
    const { category, referencingIssues } = await categoryService.setCategoryActive(
      req.user, req.params.id, req.body?.isActive
    );
    return res.json({ success: true, data: category, referencingIssues });
  } catch (err) { return next(err); }
};

module.exports = { listCategories, listAllCategories, createCategory, updateCategory, setCategoryStatus };
