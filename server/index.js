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
const ExamScheduleRevision = require('./models/ExamScheduleRevision');
const { reviewPublications } = require('./services/examTimetables');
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
        ExamScheduleRevision.init()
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
    const checkExaminations = () => reviewPublications().catch(error => console.error('Examination review failed:', error.name));
    await checkExaminations();
    setInterval(checkExaminations, 60 * 1000);

    const port = Number(process.env.PORT || 5000);

    app.listen(port, () => {
        console.log(`Server running on http://localhost:${port}`);
    });
}
start().catch(error => { console.error('Server could not start:', error.message); process.exitCode = 1; });
