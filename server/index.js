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
const AppointmentDelivery = require('./models/AppointmentDelivery');
const { runAppointmentDeliveries, POLL_MS } = require('./services/appointmentDeliveries');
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
        AppointmentDelivery.init()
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

    let checkingAppointments = false;
    const checkAppointments = async () => {
        if (checkingAppointments) return;
        checkingAppointments = true;
        try { await runAppointmentDeliveries(); }
        catch (error) { console.error('Appointment delivery worker failed:', error.name); }
        finally { checkingAppointments = false; }
    };
    // External services run after booking transactions and retry durably.
    void checkAppointments();
    setInterval(checkAppointments, POLL_MS);

    const port = Number(process.env.PORT || 5000);

    app.listen(port, () => {
        console.log(`Server running on http://localhost:${port}`);
    });
}
start().catch(error => { console.error('Server could not start:', error.message); process.exitCode = 1; });
