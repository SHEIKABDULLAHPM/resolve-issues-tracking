const Comment = require('../models/comment.model');
const issueService = require('../services/issue.service');
const activityService = require('../services/activity.service');

const createComment = async (req, res, next) => {
  try {
    await issueService.getIssue(req.user, req.body.issue);
    const comment = await Comment.create({
      content: req.body.content.trim(),
      issue: req.body.issue,
      author: req.user.id,
    });
    // Record the comment in the append-only issue activity history
    // (COMMENTED is part of the Activity action enum; spec Module 6).
    await activityService.record({
      issue: comment.issue,
      actor: req.user.id,
      action: 'COMMENTED',
      changes: [{ field: 'comment', from: null, to: String(comment._id) }],
      details: 'Comment added',
    });
    return res.status(201).json({ success: true, data: comment });
  } catch (err) {
    return next(err);
  }
};

const getComments = async (req, res, next) => {
  try {
    const issueId = req.params.issueId || req.query.issueId;
    await issueService.getIssue(req.user, issueId);
    const comments = await Comment.find({ issue: issueId }).sort({ createdAt: 1 }).populate('author');
    return res.json({ success: true, data: comments });
  } catch (err) {
    return next(err);
  }
};

module.exports = { createComment, getComments };
