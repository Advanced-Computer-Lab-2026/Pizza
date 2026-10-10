require('dotenv').config();
const connectDB = require('./config/db');
const User = require('./models/User');

async function addCoordinatorAndStaff() {
  try {
    await connectDB();
    console.log('Connected to database...');

    // 1. Check & Add Coordinator
    const coordinatorEmail = 'coordinator@guc.edu.eg';
    let coordinator = await User.findOne({ email: coordinatorEmail });
    if (!coordinator) {
      coordinator = new User({
        fullName: 'Prof. Mohamed Abdelrahman',
        email: coordinatorEmail,
        password: 'CoordinatorPass123456!',
        role: 'Coordinator',
        accountStatus: 'Active'
      });
      await coordinator.save();
      console.log('✅ Created Coordinator: coordinator@guc.edu.eg / CoordinatorPass123456!');
    } else {
      console.log('ℹ️ Coordinator already exists: coordinator@guc.edu.eg');
    }

    // 2. Check & Add Test Staff member (to test adding an advisor via Req 11)
    const staffEmail = 'tarek.mahmoud@guc.edu.eg';
    let testStaff = await User.findOne({ email: staffEmail });
    if (!testStaff) {
      testStaff = new User({
        fullName: 'Dr. Tarek Mahmoud',
        email: staffEmail,
        password: 'StaffPass123456!',
        role: 'Advisor',
        inAdvisingSystem: false, // Not yet added by coordinator!
        accountStatus: 'Active'
      });
      await testStaff.save();
      console.log('✅ Created Staff Member: tarek.mahmoud@guc.edu.eg / StaffPass123456! (Ready to add)');
    } else {
      console.log('ℹ️ Staff member already exists: tarek.mahmoud@guc.edu.eg');
    }

    // 3. Ensure Dr. Sarah Smith has inAdvisingSystem set to true
    await User.updateOne(
      { email: 'sarah.smith@guc.edu.eg', inAdvisingSystem: { $exists: false } },
      { $set: { inAdvisingSystem: true } }
    );

    console.log('\nAll done! Existing database records were preserved.');
    process.exit(0);
  } catch (error) {
    console.error('❌ Error adding coordinator/staff:', error);
    process.exit(1);
  }
}

addCoordinatorAndStaff();
