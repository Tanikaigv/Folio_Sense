const express = require("express");
const auth = require("../middleware/auth");
const admin = require("../middleware/admin");
const controller = require("../controllers/signin-request-controller");
const router = express.Router();
router.use(auth, admin);
router.get("/", controller.listPending);
router.patch("/decision", controller.decide);
module.exports = router;
