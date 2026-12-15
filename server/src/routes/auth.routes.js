const router = require('express').Router();
const authController = require('../controllers/auth.controller');
const { registerRules, loginRules } = require('../validators/auth.validator');
const validate = require('../middleware/validate.middleware');
const csrfProtection = require('../middleware/csrf.middleware');
const authMiddleware = require('../middleware/auth.middleware');
const { loginLimiter, registerLimiter } = require('../middleware/rateLimit.middleware');

// Order matters: rate limit -> CSRF -> validation -> controller.
// CSRF before validation so unauthenticated form posts cannot probe
// validation/DB behaviour without a token. `optionalAuth` on csrf-token
// binds the token to the user when already logged in.
const optionalAuth = authMiddleware.optionalAuthMiddleware;

router.get('/csrf-token', optionalAuth, authController.csrfToken);
router.post('/register', registerLimiter, csrfProtection, registerRules, validate, authController.register);
router.post('/login', loginLimiter, csrfProtection, loginRules, validate, authController.login);
router.post('/demo-login', loginLimiter, csrfProtection, authController.demoLogin);
router.post('/logout', authMiddleware, csrfProtection, authController.logout);
router.get('/me', authMiddleware, authController.me);

module.exports = router;
