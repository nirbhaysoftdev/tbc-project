// src/routes/events.js
const express = require('express');
const router  = express.Router();
const { authenticate, requireStaff, requireSuperAdmin, requireActive } = require('../middleware/auth');
const ctrl = require('../controllers/eventsController');

router.use(authenticate, requireActive);

router.get('/',              ctrl.getEvents);
router.get('/:id',           ctrl.getEvent);
router.post('/',             requireStaff, ctrl.createEvent);
router.put('/:id',           requireStaff, ctrl.updateEvent);
// Destroys every registration attached to the event.
router.delete('/:id',        requireSuperAdmin, ctrl.deleteEvent);
router.post('/:id/register', ctrl.registerForEvent);
router.delete('/:id/register', ctrl.cancelRegistration);

module.exports = router;
