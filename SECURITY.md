# SCRINUS Security & Privacy

SCRINUS is built for rooms where the content is sensitive: sermons, prayers, confidential leadership notes and family moments in a meeting. This document states the principles the product is built and operated on. The implementation details of authentication and access control are deliberately not published here; credentials and access are configured and managed by the platform administrator.

## Principles

1. **Local first.** Core presentation runs on the church's own machine and keeps working without the internet. Church data is stored on the church's own machine — there is no Scrinus cloud copy of it.
2. **The operator stays in control.** AI features assist; they never change the live output without the operator's explicit action, or an explicitly armed automation mode with confidence thresholds the operator set.
3. **Credentials stay with the operator.** Optional AI and integration features run on keys the operator supplies, kept on the operator's own machine. Scrinus servers never store them.
4. **Access is role-based.** Churches assign roles (for example Owner, Pastor, Media Director, Presentation Operator, Worship Leader, Volunteer), and sensitive actions are limited to the roles that need them. One deliberate exception: the **safety controls — blackout, clear, freeze and the emergency override — are never restricted**, because a safety control that asks permission is not a safety control.
5. **Servers expose as little as possible.** The broadcast server serves only the public application — project internals, source code and configuration are never served. Uploaded files are served defensively (active content is never rendered in the application's origin), meeting files are deleted from disk when their meeting ends, and API errors never include internal error text.
6. **Operator and control access can be locked down.** On a trusted local network the control surface is open to the church's own team; when a Scrinus server is reachable beyond that network, the administrator can require authentication for operator and control access. Pairing, meeting and upload endpoints are rate-limited, and critical live decisions are recorded in a local operator audit log (timestamp, operator, action, and the state change).

## Your data, in plain terms

- Scripture search and all church data run locally on the church media PC.
- Live transcription is the one feature that can send audio off the machine, and **the operator chooses where it goes** (Settings → AI & Intelligence → Speech Transcription Provider): the browser's built-in speech-recognition service, or an AI transcription provider the operator connects with their own key. No audio is sent anywhere while listening is off, and listening is always started by the operator, never automatically.
- Church data stored locally is **not encrypted at rest** by Scrinus. Protect it with the media PC's own device security (OS account password, disk encryption).

## Reporting a security issue

If you believe you have found a security problem in Scrinus, please report it privately to **godswilltechnologies49@gmail.com** with a description of the issue and how to reproduce it. Please do not publish details publicly before we have had a reasonable chance to fix the problem. We read every report and will respond.
