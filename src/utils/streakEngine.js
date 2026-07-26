// utils/streakEngine.js

const updateStreak = async (user) => {
    const now = new Date();
    
    // --- FIX 1: Generate Date Key in LOCAL TIME (YYYY-MM-DD) ---
    // This ensures that "Today" in your streak is the same "Today" in your heatmap
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const dateKey = `${year}-${month}-${day}`; 
    
    // --- 1. HEATMAP LOGIC ---
    if (!user.submissionCalendar) user.submissionCalendar = new Map();
    
    const currentDayCount = user.submissionCalendar.get(dateKey) || 0;
    user.submissionCalendar.set(dateKey, currentDayCount + 1);
    
    // IMPORTANT: Tell Mongoose the Map has changed
    user.markModified('submissionCalendar');

    // --- 2. STREAK LOGIC ---
    const todayMidNight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const oneDayInMs = 24 * 60 * 60 * 1000;
    let notification = null;

    if (!user.lastSolvedDate) {
        user.currentStreak = 1;
        user.longestStreak = 1;
        notification = { title: "Streak Started!", message: "You've started your first streak!", type: "streak" };
    } else {
        const lastDate = new Date(user.lastSolvedDate);
        const lastSolvedMidNight = new Date(lastDate.getFullYear(), lastDate.getMonth(), lastDate.getDate()).getTime();
        const diff = todayMidNight - lastSolvedMidNight;

        if (diff === oneDayInMs) {
            user.currentStreak += 1;
            if (user.currentStreak % 5 === 0) {
                notification = { title: "Streak Milestone!", message: `You've reached a ${user.currentStreak} day streak.`, type: "streak" };
            }
            if (user.currentStreak > user.longestStreak) {
                user.longestStreak = user.currentStreak;
            }
        } else if (diff > oneDayInMs) {
            user.currentStreak = 1;
            notification = { title: "Streak Reset", message: "A new journey begins today!", type: "streak" };
        }
    }

    user.lastSolvedDate = now;

    if (notification) {
        user.notifications.unshift({
            ...notification,
            createdAt: new Date(),
            read: false
        });
        if (user.notifications.length > 20) user.notifications.pop();
    }

    return notification; 
};

const validateStreak = (user) => {
    if (!user.lastSolvedDate) return;
    const now = new Date();
    const todayMidNight = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const lastDate = new Date(user.lastSolvedDate);
    const lastSolvedMidNight = new Date(lastDate.getFullYear(), lastDate.getMonth(), lastDate.getDate()).getTime();
    const oneDayInMs = 24 * 60 * 60 * 1000;
    
    if (todayMidNight - lastSolvedMidNight > oneDayInMs) {
        if (user.currentStreak > 0) {
            user.notifications.unshift({
                title: "Streak Lost",
                message: `Your ${user.currentStreak} day streak has expired.`,
                type: "system",
                createdAt: new Date()
            });
            user.currentStreak = 0;
        }
    }
};

module.exports = { updateStreak, validateStreak };