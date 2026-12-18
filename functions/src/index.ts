/**
 * Hub Cloud Functions entry point.
 * Backend first: everything that must not be trusted to the client
 * lives here. See docs/backend-setup.md for deployment.
 */
import {setGlobalOptions} from "firebase-functions/v2";

setGlobalOptions({region: "europe-west1", maxInstances: 10});

export {
  initialiseGiving,
  paystackWebhook,
} from "./paystack";

export {
  createAttendanceTokenFn as createAttendanceToken,
  validateAttendanceScan,
  markAttendanceManually,
  syncOfflineAttendance,
} from "./attendance";

export {
  registerChurch,
  setChurchVerification,
  decideJoinRequest,
  createRoleInvite,
  acceptRoleInvite,
  setMemberRole,
} from "./membership";

export {checkFollowUpsNow, scheduledFollowUpCheck} from "./followup";

export {
  recordCashGift,
  createExpense,
  decideExpense,
  createCorrectionEntry,
  monthlyReport,
} from "./ledger";

export {subscribeToChurchTopic, onAnnouncementCreated} from "./notifications";

export {
  getMyStreaks,
  getMyMonthlyRecap,
  checkStreakBreaksNow,
  scheduledStreakBreakCheck,
} from "./engagement";
