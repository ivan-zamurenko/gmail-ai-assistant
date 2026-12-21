# DPD Assistance

**Less time chasing information. More time getting parcels delivered.**

I work in depot operations, where a simple delivery issue can mean checking several screens, finding the right driver and putting together the information they need. I built DPD Assistance to make that work easier.

It brings parcel lookup, driver reports and delivery tasks into Discord, with a Chrome extension doing the depot work in the background.

## Latest chapter: from reports to action

Finding a problem is only the first step. Now I can turn a parcel lookup or report into a task, assign a driver and keep it visible until the work is finished.

![Delivery task list with parcel status, assigned driver and links to each task](assets/showcase/delivery-tasks.png)

### 📦 Keep the important parcels in sight

Flag a parcel for attention, add a reason and track it through **waiting → in progress → resolved**, with a separate problem state when something needs intervention. A parcel does not need to have been delivered before it can become a task. Repeated additions point to the existing active task.

### 🚚 Know who to contact

Daily route assignments are saved by date, so I can look up who handled a previous delivery and choose who should handle the next step. Task cards keep those two roles separate.

![Delivery task with an assigned driver, previous delivery details and action buttons](assets/showcase/driver-assignment.png)

### 📄 Give the driver the full picture

A report brings together delivery details, the available proof-of-delivery photo, a map and navigation links. Export it as a **PDF** or **image + text**, ready to share manually through WhatsApp. Open a driver PDF directly from a task in one click. Reports stay private, keeping the task board clear.

![Example recovery and redelivery report with a sample photo and illustrative map](assets/showcase/driver-report.png)

*These presentation visuals use demo data and illustrative layouts; the live interface may differ.*

## Also in the toolkit

- **Email queue:** bring unread Inbox conversations into one work list, track their progress and open parcel details from Discord. Replies stay in Gmail.
- **Food and pharma lists:** scan selected senders from My Depot, show parcels with confirmed local CAD in dedicated channels, and open private details. Clear status counts open compact private lists for OFD, delivered, failed and other parcels. Snapshots refresh in place and clear after 12 hours.
- **Depot overview:** one automatically updated workday panel. Start the day to check unread mail, Pending over 48 hours and monitored senders. Open your tasks for driver sync and review, or download a private DPD summary PDF.
- **Parcel lookup:** check scan history and distinguish individual parcels within one consignment.
- **Pending review:** review My Depot’s Pending lists to spot parcels that have spent multiple days in the depot without being delivered.
- **Batch rescheduling:** preview eligible changes, then move parcels to an appropriate working day. The bot filters out protected food and pharma consignments before sending an exact execution list to the work PC. Add companies with `/senders add`, view them with `/senders list`, or pause monitoring with `/senders disable` (protection stays on). No extension rebuild is needed for registry changes.
- **Label scanning:** read barcodes from photos in Google Drive and match them to depot records.

## A typical day

Sync the driver list from the open depot Dashboard. Review parcels that need attention. Create tasks from lookups or reports, assign a driver and prepare the information to send them. Keep unfinished tasks visible and close them when the work is done.

Closing a task records the operator’s decision; it does not mark a parcel as delivered in the depot system.

## What’s next

- Add selected Pending review results directly to the task board.
- Make overdue, unassigned and today’s tasks easier to spot.
- Refine the daily food and pharma follow-up using real depot feedback.
- Continue checking the complete workflow during real depot work.

These are the next improvements, not features already available. Longer term, I want to help with customer email drafts grounded in parcel history, with human review before sending.

## Built with

**JavaScript · Chrome Manifest V3 · Node.js · discord.js · Firestore · SQLite · ZXing · Google APIs**

The extension works inside the authenticated depot browser session. The Discord bot runs separately, with Firestore connecting the two and SQLite keeping driver assignments and delivery tasks. This is an operator tool that needs an authorized depot environment and private configuration to run.

For a closer look: [architecture](docs/architecture.md) · [security and configuration](docs/SECURITY.md) · [development guide](00_READ_FIRST.md) · [detailed roadmap](roadmap/ROADMAP.md).

## Why this project matters to me

This started with work I was doing by hand. It has grown into a way to combine my logistics experience with software development: understand the problem, build something useful, use it and improve it.

**I’m looking for a software development role where I can build practical tools, integrations and automation.** If that sounds like your team, [let’s connect on GitHub](https://github.com/ivan-zamurenko).

*Independent project. Not an official DPD product or endorsed by DPD.*
