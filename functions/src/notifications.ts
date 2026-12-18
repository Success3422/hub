import {getMessaging} from "firebase-admin/messaging";
import {logger} from "firebase-functions";
import {onDocumentCreated} from "firebase-functions/v2/firestore";
import {onCall} from "firebase-functions/v2/https";

import {requireApprovedMember, requireString, requireUid} from "./shared";

/** FCM topic per church; members subscribe on joining. */
export function churchTopic(churchId: string): string {
  return `church_${churchId.replace(/[^A-Za-z0-9_-]/g, "_")}`;
}

/** Subscribe this device to the church's announcement topic. */
export const subscribeToChurchTopic = onCall(async (request) => {
  const uid = requireUid(request.auth);
  const churchId = requireString(request.data?.churchId, "churchId");
  const fcmToken = requireString(request.data?.fcmToken, "fcmToken");
  await requireApprovedMember(churchId, uid);
  await getMessaging().subscribeToTopic(fcmToken, churchTopic(churchId));
  return {topic: churchTopic(churchId)};
});

/**
 * Urgent announcements push to every subscribed member of the church.
 * Ordinary announcements stay on the noticeboard (no push), matching
 * the brief: pinned first, urgent also notifies.
 */
export const onAnnouncementCreated = onDocumentCreated(
  "churches/{churchId}/announcements/{announcementId}",
  async (event) => {
    const data = event.data?.data();
    if (!data || data.urgent !== true) return;
    const {churchId, announcementId} = event.params;
    try {
      await getMessaging().send({
        topic: churchTopic(churchId),
        notification: {
          title: (data.title as string) ?? "Church announcement",
          body: (data.body as string) ?? "",
        },
        data: {
          churchId,
          announcementId,
          category: (data.category as string) ?? "General",
        },
      });
      logger.info("Urgent announcement pushed", {churchId, announcementId});
    } catch (error) {
      logger.error("Announcement push failed", {churchId, error});
    }
  },
);
