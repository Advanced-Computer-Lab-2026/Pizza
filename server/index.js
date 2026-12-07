require('dotenv').config();
const connectDB = require("./config/db");
const {
    runAdvisingDeadlineReminders
} = require('./services/advisingDeadlineReminder');
const createApp = require('./app');
const AuthSession = require('./models/AuthSession');
const AuthRateLimit = require('./models/AuthRateLimit');
const CourseOffering = require('./models/CourseOffering');
const PaymentTransaction = require('./models/PaymentTransaction');
const DeferredCharge = require('./models/DeferredCharge');
const WalletTransaction = require('./models/WalletTransaction');
const Notification = require('./models/Notification');
const AdvisingConversation = require('./models/AdvisingConversation');
const AdvisingMessage = require('./models/AdvisingMessage');
const Announcement = require('./models/Announcement');
const AnnouncementReceipt = require('./models/AnnouncementReceipt');
const AdvisorOutOfOffice = require('./models/AdvisorOutOfOffice');
const AdvisorAutoReplyJob = require('./models/AdvisorAutoReplyJob');
const http = require('node:http');
const { attachAdvisingChat } = require('./services/advisingChatRealtime');
const { runAnnouncementWorker } = require('./services/advisingAnnouncements');
const { runOutOfOfficeWorker } = require('./services/advisorOutOfOffice');
async function start() {
    const app = createApp();

    // Connect to MongoDB first
    await connectDB();

    // Build the unique reminder index before the first worker pass.
    await Promise.all([
        AuthSession.init(),
        AuthRateLimit.init(),
        CourseOffering.init(),
        PaymentTransaction.init(),
        DeferredCharge.init(),
        WalletTransaction.init(),
        Notification.init(),
        // REQ 156: the unique pair and duplicate-message indexes must exist before chat traffic.
        AdvisingConversation.init(),
        AdvisingMessage.init(),
        Announcement.init(),
        AnnouncementReceipt.init(),
        AdvisorOutOfOffice.init(),
        AdvisorAutoReplyJob.init()
    ]);

    let checkingAdvisingDeadlines = false;
    const checkAdvisingDeadlines = async () => {
        if (checkingAdvisingDeadlines) return;
        checkingAdvisingDeadlines = true;
        try {
            await runAdvisingDeadlineReminders();
        } catch (error) {
            console.error('Advising deadline reminder check failed:', error.message);
        } finally {
            checkingAdvisingDeadlines = false;
        }
    };

    // Check immediately and then every hour
    await checkAdvisingDeadlines();
    setInterval(checkAdvisingDeadlines, 60 * 60 * 1000);

    let deliveringAnnouncements = false;
    const checkAnnouncements = async () => {
        if (deliveringAnnouncements) return;
        deliveringAnnouncements = true;
        try {
            await runAnnouncementWorker();
        } catch (error) {
            console.error('Announcement delivery check failed:', error.message);
        } finally {
            deliveringAnnouncements = false;
        }
    };
    // Announcement and per-recipient receipt state lives in MongoDB, so due work resumes after restarts.
    await checkAnnouncements();
    setInterval(checkAnnouncements, 5 * 1000);

    let checkingOutOfOffice = false;
    let lastOutOfOfficeLogAt = 0;
    const checkOutOfOffice = async startup => {
        if (checkingOutOfOffice) return;
        checkingOutOfOffice = true;
        try {
        const result = await runOutOfOfficeWorker();
        const now = Date.now();
        if (startup || result.due || result.queued || result.processed || now - lastOutOfOfficeLogAt >= 60_000) {
          console.info(`[REQ166] out-of-office worker ${startup ? 'startup' : 'recurring'} pass: ` +
            `configs=${result.checked} active=${result.active} due=${result.due} recovered=${result.queued} delivered=${result.processed}`);
          lastOutOfOfficeLogAt = now;
        }
        } catch (error) {
        console.error('[REQ166] out-of-office worker pass failed:', error.stack || error.message);
        } finally {
            checkingOutOfOffice = false;
        }
    };
    // The period and state are stored in MongoDB; startup and recurring checks recover missed transitions.
    await checkOutOfOffice(true);
    setInterval(checkOutOfOffice, 15 * 1000);

    const port = Number(process.env.PORT || 5000);

    // REQ 156: Socket.IO (namespace /advising-chat) shares the HTTP server and port with the REST API.
    const server = http.createServer(app);
    attachAdvisingChat(server, { origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' });

    server.listen(port, () => {
        console.log(`Server running on http://localhost:${port}`);
    });
}
start().catch(error => { console.error('Server could not start:', error.message); process.exitCode = 1; });
