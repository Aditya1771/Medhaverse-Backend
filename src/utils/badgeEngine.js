// utils/badgeEngine.js

// Thresholds for solved problems
const MILESTONES = [
    { id: '1-solved', count: 1 },
    { id: '5-solved', count: 5 },
    { id: '10-solved', count: 10 },
    { id: '25-solved', count: 25 },
    { id: '50-solved', count: 50 },
    { id: '100-solved', count: 100 },
];

const checkAndAwardBadges = async (user, ProblemModel) => {
    if (!user) return [];

    const solvedCount = Array.isArray(user.problemSolved) ? user.problemSolved.length : 0;
    if (!Array.isArray(user.badges)) user.badges = [];
    if (!Array.isArray(user.notifications)) user.notifications = [];

    const currentBadgeIds = user.badges
        .map(b => (typeof b === 'string' ? b : b?.badgeId))
        .filter(Boolean);

    let newlyEarned = [];

    // 1. Check Solving Milestones
    MILESTONES.forEach(milestone => {
        if (solvedCount >= milestone.count && !currentBadgeIds.includes(milestone.id)) {
            newlyEarned.push({ badgeId: milestone.id, unlockedAt: new Date() });
        }
    });

    // 2. Check Creation Milestone (Safe model guard)
    if (ProblemModel && typeof ProblemModel.countDocuments === 'function') {
        try {
            const createdCount = await ProblemModel.countDocuments({ problemCreator: user._id });
            if (createdCount >= 1 && !currentBadgeIds.includes('creator-1')) {
                newlyEarned.push({ badgeId: 'creator-1', unlockedAt: new Date() });
            }
        } catch (err) {
            console.error("Error checking problem creation milestone:", err);
        }
    }

    // 3. Attach Badges & Create In-App Notifications
    if (newlyEarned.length > 0) {
        user.badges.push(...newlyEarned);

        newlyEarned.forEach(badge => {
            const formattedName = badge.badgeId.replace(/-/g, ' ').toUpperCase();
            user.notifications.unshift({
                title: "Badge Unlocked!",
                message: `Congratulations! You've earned the ${formattedName} badge.`,
                type: "badge",
                createdAt: new Date(),
                read: false
            });
        });

        // Cap notification queue to 20 items
        while (user.notifications.length > 20) {
            user.notifications.pop();
        }

        user.markModified('badges');
        user.markModified('notifications');
        // We let the caller invoke save() to keep transactions atomic
    }
    
    return newlyEarned.map(b => b.badgeId);
};

module.exports = { checkAndAwardBadges, MILESTONES };
