import LoginShowcase from "./components/LoginShowcase";
import API from "./api";
import { loadFromDatabase, flushSync, refreshFromDatabase } from "./dataSync";
import {
    fetchDailyLimits,
    limitFor,
    buildCallList,
    activeLoad,
    isFinishedCustomer,
    limitMessage
} from "./dailyQuota";
import { Fragment, useEffect, useMemo, useState } from "react";
import loginLock from "./assets/login-lock.jpeg";
import {
    scanAllocations,
    SCAN_INTERVAL_MS,
    SALES_REPS,
    isOnApprovedLeave as engineIsOnApprovedLeave
} from "./allocationEngine";
import {
    CALLBACK_STATUS,
    getReminderStage,
    formatCountdown,
    formatCallbackTime,
    isCallbackOpen,
    toLocalInputValue,
    getCallbackPhase,
    isCustomerCallback
} from "./callbackEngine";

import {
    Routes,
    Route,
    Navigate,
    useNavigate
} from "react-router-dom";
import {
    ResponsiveContainer,
    AreaChart,
    Area,
    BarChart,
    Bar,
    PieChart,
    Pie,
    Cell,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    Legend
} from "recharts";
import {
    CHART_COLORS,
    OUTCOME_COLORS,
    GRID_PROPS,
    X_AXIS_PROPS,
    Y_AXIS_PROPS,
    TOOLTIP_PROPS,
    LEGEND_PROPS,
    PIE_PROPS,
    BAR_RADIUS,
    LINE_WIDTH
} from "./chartTheme";
import {
    LayoutDashboard,
    Users,
    Phone,
    CalendarDays,
    ClipboardList,
    BarChart3,
    Settings,
    LogOut,
    BrainCircuit,
    History,
    FileText,
    
    Upload,
    CheckCircle,
    Menu,
    Bell,
    Layers,
    Briefcase,
    Mail,
    MessageSquare,
    Lock,
    Eye,
    EyeOff,
    ChevronDown,
    ChevronRight,
    Zap,
    Target,
Sparkles,
ShieldCheck,
RefreshCw,
ClipboardCheck,

    LockKeyhole,
} from "lucide-react";

// ======================================
// DEMO CUSTOMER DATA
// ======================================

const DEMO_CUSTOMERS = [
    {
        id: "C001",
        name: "Arun Kumar",
        email: "arun@example.com",
        phone: "9876543210",
        interest: "High",
        propensity: 92,
        preferredTime: "10:00 AM - 11:00 AM",
        status: "New",
        assignedTo: "S001",
        callbacks: 0
    },
    {
        id: "C002",
        name: "Priya Sharma",
        email: "priya@example.com",
        phone: "9876543211",
        interest: "High",
        propensity: 86,
        preferredTime: "2:00 PM - 3:00 PM",
        status: "Interested",
        assignedTo: "S001",
        callbacks: 1
    },
    {
        id: "C003",
        name: "Rahul Verma",
        email: "rahul@example.com",
        phone: "9876543212",
        interest: "Medium",
        propensity: 65,
        preferredTime: "4:00 PM - 5:00 PM",
        status: "Follow-up",
        assignedTo: "S002",
        callbacks: 0
    },
    {
        id: "C004",
        name: "Sneha Reddy",
        email: "sneha@example.com",
        phone: "9876543213",
        interest: "Very High",
        propensity: 97,
        preferredTime: "11:00 AM - 12:00 PM",
        status: "New",
        assignedTo: "S002",
        callbacks: 0
    },
    {
        id: "C005",
        name: "Vikram Singh",
        email: "vikram@example.com",
        phone: "9876543214",
        interest: "Low",
        propensity: 28,
        preferredTime: "5:00 PM - 6:00 PM",
        status: "On Hold",
        assignedTo: "S001",
        callbacks: 3
    }
];

// ======================================
// LOCAL STORAGE HELPERS
// ======================================

function initializeData() {
    if (!localStorage.getItem("crm_customers")) {
        localStorage.setItem(
            "crm_customers",
            JSON.stringify(DEMO_CUSTOMERS)
        );
    }

    if (!localStorage.getItem("crm_followups")) {
        localStorage.setItem(
            "crm_followups",
            JSON.stringify([])
        );
    }

    if (!localStorage.getItem("crm_requests")) {
        localStorage.setItem(
            "crm_requests",
            JSON.stringify([])
        );
    }

    if (!localStorage.getItem("crm_pipelines")) {
        localStorage.setItem(
            "crm_pipelines",
            JSON.stringify([])
        );
    }
}

function getData(key) {
    try {
        return JSON.parse(
            localStorage.getItem(key) || "[]"
        );
    } catch {
        return [];
    }
}

function saveData(key, data) {
    localStorage.setItem(
        key,
        JSON.stringify(data)
    );
}

// ======================================
// LOGIN PAGE
// ======================================

function LoginPage({ onLogin }) {
    const navigate = useNavigate();

    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(false);
    const [showPassword, setShowPassword] = useState(false);
    async function handleLogin(e) {
        e.preventDefault();
        setError("");
        setLoading(true);

        try {
            const response = await API.post("/auth/login", {
    email: email.trim(),
    password
});
            if (!response.data.token || !response.data.user) {
                throw new Error("Invalid login response from server");
            }

            const loggedInUser = response.data.user;

            localStorage.setItem("crm_token", response.data.token);
            localStorage.setItem("crm_user", JSON.stringify(loggedInUser));
            await loadFromDatabase();

            initializeData();
            onLogin(loggedInUser);
            navigate("/dashboard", { replace: true });

        } catch (err) {
            setError(
                err.response?.data?.message ||
                err.message ||
                "Unable to connect to the server"
            );
        } finally {
            setLoading(false);
        }
    }

          return (
        <div
            className="rf-page"
            style={{
                /* shrink the whole login screen (left showcase + sign-in card) */
                zoom: 0.94,
                minHeight: "calc(100vh / 0.94)",
                height: "auto"
            }}
        >

            {/* LEFT */}
            <section className="rf-left">

                <div className="rf-brand">
                    <div className="rf-brand-icon">
                        <BrainCircuit size={34} />
                    </div>
                    <div>
                        <div className="rf-brand-name">SalesAI CRM</div>
                        <div className="rf-brand-sub">AUTOMATE · ANALYZE · GROW</div>
                    </div>
                </div>

               

                <h2 className="rf-title">
                    Smarter Sales.
                    <br />
                    <span className="rf-accent">Stronger</span>
                    <br />
                    Customer
                    <br />
                    Relationships.
                </h2>

             

                <LoginShowcase />

            </section>

            {/* RIGHT */}
            <section className="rf-right">

                <div className="rf-card">

                <img
    src={loginLock}
    alt="Secure login"
    style={{
        width: 140,
        height: "auto",
        display: "block",
        margin: "0 auto 8px",
        mixBlendMode: "screen",
        WebkitMaskImage: "radial-gradient(circle at center, #000 55%, transparent 78%)",
        maskImage: "radial-gradient(circle at center, #000 55%, transparent 78%)",
        filter: "brightness(1.35) contrast(1.1) saturate(1.2) drop-shadow(0 0 22px rgba(34,167,240,.65))"
    }}
/>

                    <h1 className="rf-form-title">Sign in to continue</h1>
                    <p className="rf-form-sub">
                        Enter your credentials to access your account
                    </p>

                    <form onSubmit={handleLogin}>

                       

                        <label className="rf-label">Email Address</label>
                        <div className="rf-field">
                            <Mail className="rf-icon" size={22} />
                            <input
                                type="email"
                                required
                                value={email}
                                onChange={e => setEmail(e.target.value)}
                                placeholder="Enter your email"
                                className="rf-input"
                            />
                        </div>

                        <label className="rf-label">Password</label>
                        <div className="rf-field">
                            <Lock className="rf-icon" size={22} />
                            <input
                                type={showPassword ? "text" : "password"}
                                required
                                value={password}
                                onChange={e => setPassword(e.target.value)}
                                placeholder="Enter your password"
                                className="rf-input"
                            />
                            <button
                                type="button"
                                className="rf-eye"
                                onClick={() => setShowPassword(!showPassword)}
                            >
                                {showPassword ? <EyeOff size={22} /> : <Eye size={22} />}
                            </button>
                        </div>

                        {error && <div className="rf-error">{error}</div>}

                        <button type="submit" disabled={loading} className="rf-submit">
                            {loading ? "Signing in..." : "Sign In"}
                            {!loading && <ChevronRight size={22} />}
                        </button>

                    </form>

                   

                </div>

            </section>

        </div>
    );
}

// ======================================
// ROLE-BASED SIDEBAR MENUS
// ======================================
// ======================================
// CALLBACK REMINDER POPUP
// ======================================

function CallbackReminderHost({
    user,
    onAttend,
    onReschedule,
    protectedId,
    onMissed
}) {
    const [now, setNow] = useState(() => new Date());
        // Check for Missed callbacks now and then every 30 seconds.
    useEffect(() => {
        const scan = () => {
            upgradeInterestedFollowups(user.id);

            if (markMissedCallbacks(user.id, protectedId) && onMissed) {
                onMissed();
            }
        };

        scan();
        const timer = setInterval(scan, 30000);
        return () => clearInterval(timer);
    }, [user.id, protectedId]);
    // Re-check the clock every second (also drives the live countdown).
    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 1000);
        return () => clearInterval(timer);
    }, []);

    // Read fresh data every tick so changes made in other panels are seen.
    const stored = getData("crm_followups");
    const allFollowups = Array.isArray(stored) ? stored : [];

    const dueItems = allFollowups
        .filter(item => String(item.salesId) === String(user.id))
        .map(item => ({ item, stage: getReminderStage(item, now) }))
        .filter(entry => entry.stage !== null)
        .sort((a, b) => {
            if (a.stage !== b.stage) return a.stage === "due" ? -1 : 1;
            return new Date(a.item.dueAt) - new Date(b.item.dueAt);
        });

    if (dueItems.length === 0) return null;

    const { item, stage } = dueItems[0];
    const isDue = stage === "due";
    const remaining = new Date(item.dueAt).getTime() - now.getTime();

    // Remember (in localStorage) that this reminder was seen.
    // It is tied to the exact dueAt value, so a new schedule gets new reminders.
    function acknowledge() {
        const updated = getData("crm_followups").map(f => {
            if (f.id !== item.id) return f;

            return isDue
                ? {
                    ...f,
                    dueAckFor: item.dueAt,
                    dueAckAt: new Date().toISOString()
                }
                : {
                    ...f,
                    hourAckFor: item.dueAt,
                    hourAckAt: new Date().toISOString()
                };
        });

        saveData("crm_followups", updated);
        setNow(new Date());
    }

    function handleAttend() {
        acknowledge();
        if (onAttend) onAttend(item);
    }

        function handleReschedule() {
        if (onReschedule) onReschedule(item);
    }
    return (
        <div className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] max-w-sm">
            <div className="bg-white rounded-2xl w-full overflow-hidden cb-pop border border-slate-200 shadow-2xl">

                <div
                    className={`px-6 py-4 text-white flex items-center justify-between gap-3 ${
                        isDue ? "bg-red-600" : "brand-gradient"
                    }`}
                >
                    <div className="flex items-center gap-3">
                        <Bell size={24} className="animate-pulse" />

                        <h3 className="text-lg font-bold text-white">
                            {isDue
                                ? "Customer Callback Due Now!"
                                : "Upcoming Customer Callback!"}
                        </h3>
                    </div>

                    <button
                        type="button"
                        onClick={acknowledge}
                        title="Dismiss"
                        className="text-white/80 hover:text-white text-2xl leading-none"
                    >
                        ×
                    </button>
                </div>

                <div className="p-6 space-y-4">

                    {isDue ? (
                        <p className="text-slate-700">
                            It is time to contact{" "}
                            <span className="font-semibold">
                                {item.customerName || "the customer"}
                            </span>
                            . Please attend the callback.
                        </p>
                    ) : (
                        <p className="text-slate-700">
                            You have{" "}
                            <span className="font-semibold">
                                {formatCountdown(remaining)}
                            </span>{" "}
                            to prepare for this customer call.
                        </p>
                    )}

                    <div className="bg-slate-50 rounded-xl p-4 space-y-2 text-sm">
                        <div className="flex justify-between gap-3">
                            <span className="text-slate-500">Customer</span>
                            <span className="font-semibold text-right">
                                {item.customerName || "Customer"}
                            </span>
                        </div>

                        <div className="flex justify-between gap-3">
                            <span className="text-slate-500">
                                Scheduled Callback
                            </span>
                            <span className="font-semibold text-right">
                                {formatCallbackTime(item.dueAt)}
                            </span>
                        </div>

                        <div>
                            <span className="text-slate-500">
                                Customer's Message
                            </span>
                            <p className="mt-1 font-medium text-slate-800 break-words">
                                {item.customerMessage || "No message was recorded."}
                            </p>
                        </div>
                    </div>

                    {dueItems.length > 1 && (
                        <p className="text-xs text-slate-500">
                            {dueItems.length - 1} more callback
                            {dueItems.length - 1 > 1 ? "s" : ""} waiting
                        </p>
                    )}

                    <div className="flex flex-col sm:flex-row gap-3">
                        <button
                            type="button"
                            onClick={handleAttend}
                            className="flex-1 bg-green-600 hover:bg-green-700 text-white px-4 py-3 rounded-xl font-medium"
                        >
                            <Phone size={16} className="inline mr-2" />
                            Attend Call
                        </button>

                        <button
                            type="button"
                            onClick={handleReschedule}
                            className="flex-1 brand-gradient text-white px-4 py-3 rounded-xl font-medium"
                        >
                            <CalendarDays size={16} className="inline mr-2" />
                            Reschedule
                        </button>
                    </div>

                </div>
            </div>
        </div>
    );
}
// ======================================
// REPRESENTATIVE RESCHEDULE (Reschedule button)
// ======================================

// Saves a change made by the representative on an existing callback.
// - keeps the old date inside callbackHistory
// - does NOT add to customerRescheduleCount and never asks the Manager.
//   Customer requests are counted in Attend Call -> Callback Requested.
// Returns { ok: true, item } or { ok: false, error }.
function applyRepReschedule(followupId, newDueAt, reason, userId) {
    const newDue = new Date(newDueAt);

    if (Number.isNaN(newDue.getTime()) || newDue <= new Date()) {
        return { ok: false, error: "Select a valid future date and time." };
    }

    const cleanReason = String(reason || "").trim();

    const stored = getData("crm_followups");
    const all = Array.isArray(stored) ? stored : [];
    const target = all.find(f => f.id === followupId);

    if (!target || !isCallbackOpen(target)) {
        return { ok: false, error: "This callback is no longer open." };
    }

    const oldDue = new Date(target.dueAt);

    if (
        !Number.isNaN(oldDue.getTime()) &&
        oldDue.getTime() === newDue.getTime()
    ) {
        return {
            ok: false,
            error: "The new time must be different from the current time."
        };
    }

    const nowIso = new Date().toISOString();
    let savedItem = null;

    const updated = all.map(f => {
        if (f.id !== followupId) return f;

        const history = Array.isArray(f.callbackHistory)
            ? f.callbackHistory
            : [
                {
                    type: "Original",
                    dueAt: f.dueAt,
                    reason: f.customerMessage || "",
                    recordedAt: f.createdAt || nowIso,
                    recordedBy: f.salesId
                }
            ];

        savedItem = {
            ...f,
            dueAt: newDue.toISOString(),
            status: "Pending",
            callbackStatus: CALLBACK_STATUS.PENDING,
            lastRescheduledAt: nowIso,
            callbackHistory: [
                ...history,
                {
                    type: "Internal Change",
                    previousDueAt: f.dueAt,
                    dueAt: newDue.toISOString(),
                    reason: cleanReason || "Representative changed the schedule",
                    recordedAt: nowIso,
                    recordedBy: userId
                }
            ]
        };

        return savedItem;
    });

    saveData("crm_followups", updated);

    return { ok: true, item: savedItem };
}

// Open "Interested" follow-ups saved earlier get the same actions as callbacks.
// Items already more than 1 hour overdue are left as they are,
// otherwise they would be marked Missed straight away.
function upgradeInterestedFollowups(salesId) {
    const stored = getData("crm_followups");
    const all = Array.isArray(stored) ? stored : [];
    let changed = false;

    const updated = all.map(f => {
        if (
            String(f.salesId) !== String(salesId) ||
            f.isCustomerCallback ||
           ![
    "Follow-up with interested customer",
    "Automatic callback after no answer"
].includes(f.reason) ||
            f.status === "Completed" ||
            f.status === "Closed" ||
            !(Date.now() - new Date(f.dueAt).getTime() < MISSED_GRACE_MS)
        ) {
            return f;
        }

        changed = true;

        return {
            ...f,
            isCustomerCallback: true,
            callbackStatus: CALLBACK_STATUS.PENDING,
            originalDueAt: f.dueAt,
            customerRescheduleCount: 0,
            callbackHistory: [
                {
                    type: "Original",
                    dueAt: f.dueAt,
                    reason: f.reason,
                    recordedAt: f.createdAt || new Date().toISOString(),
                    recordedBy: f.salesId
                }
            ]
        };
    });

    if (changed) saveData("crm_followups", updated);
}

function CallbackRescheduleModal({ item, user, onClose, onSaved }) {
    const [newDate, setNewDate] = useState("");
    const [reason, setReason] = useState("");
    const [error, setError] = useState("");

    function handleSave(e) {
        e.preventDefault();
        setError("");

        const result = applyRepReschedule(
            item.id,
            newDate,
            reason,
            user.id
        );

        if (!result.ok) {
            setError(result.error);
            return;
        }

        if (onSaved) onSaved(result.item);
    }

    const count = Number(item.customerRescheduleCount || 0);

    return (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 cb-fade-in">
            <form
                onSubmit={handleSave}
                className="bg-white rounded-2xl card-shadow w-full max-w-md overflow-hidden cb-pop"
            >
                <div className="px-6 py-4 brand-gradient text-white flex items-center gap-3">
                    <CalendarDays size={24} />
                    <h3 className="text-lg font-bold text-white">
                        Reschedule Callback
                    </h3>
                </div>

                <div className="p-6 space-y-4">

                    <div className="bg-slate-50 rounded-xl p-4 space-y-2 text-sm">
                        <div className="flex justify-between gap-3">
                            <span className="text-slate-500">Customer</span>
                            <span className="font-semibold text-right">
                                {item.customerName || "Customer"}
                            </span>
                        </div>

                        <div className="flex justify-between gap-3">
                            <span className="text-slate-500">
                                Current schedule
                            </span>
                            <span className="font-semibold text-right">
                                {formatCallbackTime(item.dueAt)}
                            </span>
                        </div>

                        <div className="flex justify-between gap-3">
                            <span className="text-slate-500">
                                Customer reschedules so far
                            </span>
                            <span className="font-semibold">{count}</span>
                        </div>

                        <div>
                            <span className="text-slate-500">
                                Customer's message
                            </span>
                            <p className="mt-1 text-slate-800 break-words">
                                {item.customerMessage || "—"}
                            </p>
                        </div>
                    </div>

                    <div>
                        <label className="block mb-2 font-medium">
                            New Callback Date and Time
                        </label>

                        <input
                            type="datetime-local"
                            required
                            min={toLocalInputValue(new Date())}
                            value={newDate}
                            onChange={e => setNewDate(e.target.value)}
                            className="border p-3 rounded-lg w-full"
                        />
                    </div>

                    <div>
                        <label className="block mb-2 font-medium">
                            Your Reason (optional)
                        </label>

                        <textarea
                            value={reason}
                            onChange={e => setReason(e.target.value)}
                            maxLength={500}
                            placeholder="Example: I am in another meeting."
                            className="border p-3 rounded-lg w-full min-h-20"
                        />
                    </div>

                    <p className="text-xs text-slate-500">
                        This is a change from <b>your</b> side. It is not
                        counted as a customer reschedule. If the customer asked
                        for another time, use <b>Attend Call</b> and choose
                        <b> Callback Requested</b>.
                    </p>

                    {error && (
                        <div className="bg-red-50 text-red-700 p-3 rounded-lg text-sm">
                            {error}
                        </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-3">
                        <button
                            type="submit"
                            className="flex-1 brand-gradient text-white px-4 py-3 rounded-xl font-medium"
                        >
                            Save New Schedule
                        </button>

                        <button
                            type="button"
                            onClick={onClose}
                            className="flex-1 border px-4 py-3 rounded-xl font-medium"
                        >
                            Cancel
                        </button>
                    </div>

                </div>
            </form>
        </div>
    );
}
// ======================================
// CALLBACK DETAILS (status, count, history) - used in Follow-ups
// ======================================

function CallbackDetails({ item }) {
    const [now, setNow] = useState(() => new Date());
    const [showHistory, setShowHistory] = useState(false);

    // Keep the status chip fresh (Pending -> Upcoming -> Due Now).
    useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), 15000);
        return () => clearInterval(timer);
    }, []);

    if (!isCustomerCallback(item)) return null;

    const phase = getCallbackPhase(item, now);
    const count = Number(item.customerRescheduleCount || 0);
    const history = Array.isArray(item.callbackHistory)
        ? item.callbackHistory
        : [];

    const phaseStyle = {
        "Pending": "bg-slate-100 text-slate-700",
        "Upcoming": "bg-blue-100 text-blue-700",
        "Due Now": "bg-red-100 text-red-700",
        "Completed": "bg-green-100 text-green-700",
        "Missed": "bg-orange-100 text-orange-700",
        "Customer Unavailable": "bg-yellow-100 text-yellow-700"
    }[phase] || "bg-slate-100 text-slate-700";

    const countStyle =
        count === 0
            ? "bg-slate-100 text-slate-600"
            : count === 1
            ? "bg-blue-100 text-blue-700"
            : count === 2
            ? "bg-yellow-100 text-yellow-700"
            : "bg-red-100 text-red-700";

    // Number the customer reschedules in order: 1, 2, 3 ...
    let rescheduleNumber = 0;

    return (
        <div className="mt-4 border-t pt-4 space-y-3">

            <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className={`px-3 py-1 rounded-full font-medium ${phaseStyle}`}>
                    Status: {phase}
                </span>

                {item.callbackStatus === CALLBACK_STATUS.RESCHEDULED &&
                    phase !== "Completed" && (
                    <span className="px-3 py-1 rounded-full font-medium bg-purple-100 text-purple-700">
                        Rescheduled
                    </span>
                )}

                <span className={`px-3 py-1 rounded-full font-medium ${countStyle}`}>
                    Customer reschedules: {count}
                </span>

                {count > 3 && (
                    <span className="px-3 py-1 rounded-full font-medium bg-red-600 text-white">
                        Manager review requested
                    </span>
                )}
            </div>

            <p className="text-sm text-slate-600 break-words">
                <span className="font-medium text-slate-700">
                    Customer's message:
                </span>{" "}
                {item.customerMessage || "—"}
            </p>
                        {phase === "Missed" && (
                <p className="text-sm text-orange-700">
                    Missed: the callback was not attended
                    {item.missedAt
                        ? ` (marked ${formatCallbackTime(item.missedAt)})`
                        : ""}
                    . This does not count as a customer reschedule.
                </p>
            )}

            {phase === "Customer Unavailable" && (
                <p className="text-sm text-yellow-700">
                    Customer Unavailable: the representative called but the
                    customer did not answer. This does not count as a customer
                    reschedule.
                </p>
            )}

            {history.length > 0 && (
                <div>
                    <button
                        type="button"
                        onClick={() => setShowHistory(v => !v)}
                        className="text-sm text-blue-600 hover:underline"
                    >
                        {showHistory ? "Hide" : "View"} callback history (
                        {history.length})
                    </button>

                    {showHistory && (
                        <ol className="mt-3 space-y-3 border-l-2 border-slate-200 pl-4 cb-fade-in">
                            {history.map((entry, index) => {
                                let label = "Original schedule";

                                if (entry.type === "Customer Reschedule") {
                                    rescheduleNumber += 1;
                                    label = `Customer reschedule ${rescheduleNumber}`;
                                } else if (entry.type === "Internal Change") {
                                    label = "Internal schedule change (not counted)";
                                }

                                return (
                                    <li key={index} className="text-sm">
                                        <p className="font-semibold text-slate-800">
                                            {label}
                                        </p>

                                        {entry.previousDueAt && (
                                            <p className="text-slate-500">
                                                Previous:{" "}
                                                {formatCallbackTime(entry.previousDueAt)}
                                            </p>
                                        )}

                                        <p className="text-slate-600">
                                            {entry.previousDueAt ? "New" : "Scheduled"}:{" "}
                                            {formatCallbackTime(entry.dueAt)}
                                        </p>

                                        <p className="text-slate-600 break-words">
                                            Reason: {entry.reason || "—"}
                                        </p>

                                        <p className="text-xs text-slate-400">
                                            Recorded {formatCallbackTime(entry.recordedAt)}
                                        </p>
                                    </li>
                                );
                            })}
                        </ol>
                    )}
                </div>
            )}
        </div>
    );
}
// ======================================
// MANAGER REASSIGNMENT REQUEST (4th customer reschedule)
// ======================================

// Creates or updates the "Callback Reassignment" request in crm_requests.
// It does NOT move the customer - the Manager decides.
// Returns the saved request.
function createCallbackReassignmentRequest(callback) {
    if (!callback) return null;

    const storedRequests = getData("crm_requests");
    const requests = Array.isArray(storedRequests) ? storedRequests : [];

    // One open request per customer: a further reschedule updates it.
    // If the Manager already decided the earlier one, a new one is created.
    const pendingRequest = requests.find(
        r =>
            r.type === "Callback Reassignment" &&
            r.status === "Pending" &&
            String(r.customerId) === String(callback.customerId)
    );

    const storedCustomers = getData("crm_customers");
    const customer =
        (Array.isArray(storedCustomers) ? storedCustomers : []).find(
            c => String(c.id) === String(callback.customerId)
        ) || {};

    const score =
        customer.propensity === undefined || customer.propensity === null
            ? null
            : Number(customer.propensity);

    const category =
        customer.interest ||
        (score === null || !Number.isFinite(score)
            ? "Not available"
            : score >= 75
            ? "High"
            : score >= 50
            ? "Medium"
            : "Low");

    const history = Array.isArray(callback.callbackHistory)
        ? callback.callbackHistory
        : [];

    const request = {
        id: pendingRequest ? pendingRequest.id : Date.now(),
        type: "Callback Reassignment",
        status: "Pending",
        createdAt: pendingRequest
            ? pendingRequest.createdAt
            : new Date().toISOString(),
        callbackId: callback.id,
        customerId: callback.customerId,
        customerName: callback.customerName || customer.name || "Customer",
        salesId: callback.salesId,
        currentSalesId: callback.salesId,
        propensity: score !== null && Number.isFinite(score) ? score : null,
        propensityCategory: category,
        customerRescheduleCount: Number(
            callback.customerRescheduleCount || 0
        ),
        originalCallbackAt:
            callback.originalDueAt ||
            (history[0] && history[0].dueAt) ||
            callback.dueAt,
        latestCallbackAt: callback.dueAt,
        latestCustomerMessage: callback.customerMessage || "",
        callbackHistory: history,
        reason:
            "Customer has requested a different callback time more than 3 times."
    };

    saveData(
        "crm_requests",
        pendingRequest
            ? requests.map(r => (r === pendingRequest ? request : r))
            : [...requests, request]
    );

    // Link the request to the callback.
    const storedFollowups = getData("crm_followups");

    saveData(
        "crm_followups",
        (Array.isArray(storedFollowups) ? storedFollowups : []).map(f =>
            f.id === callback.id
                ? { ...f, reassignmentRequestId: request.id }
                : f
        )
    );

    return request;
}

// Small message box shown to the rep after a reassignment request is sent.
function CallbackNoticeModal({ message, onClose }) {
    return (
        <div className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] max-w-sm">
            <div className="bg-white rounded-2xl w-full overflow-hidden cb-pop border border-slate-200 shadow-2xl">
                <div className="px-6 py-4 brand-gradient text-white flex items-center gap-3">
                    <Bell size={24} />
                    <h3 className="text-lg font-bold text-white">
                        Manager Review Requested
                    </h3>
                </div>

                <div className="p-6 space-y-4">
                    <p className="text-slate-700">{message}</p>

                    <button
                        type="button"
                        onClick={onClose}
                        className="w-full brand-gradient text-white px-4 py-3 rounded-xl font-medium"
                    >
                        OK
                    </button>
                </div>
            </div>
        </div>
    );
}
// ======================================
// MANAGER: CALLBACK REASSIGNMENT REQUESTS
// ======================================

const REP_NAMES = {
    S001: "Sales Representative 1",
    S002: "Sales Representative 2"
};

function repLabel(id) {
    if (!id) return "Unassigned";
    return REP_NAMES[id] ? `${REP_NAMES[id]} (${id})` : String(id);
}

function asArray(value) {
    return Array.isArray(value) ? value : [];
}
function isUnderManagerReview(customerId) {
    return asArray(getData("crm_requests")).some(
        r =>
            r.type === "Callback Reassignment" &&
            r.status === "Pending" &&
            String(r.customerId) === String(customerId)
    );
}
// Reps who may receive the customer: not the current owner, and not on
// approved leave today. Least-loaded rep comes first.
function getEligibleReps(currentRepId) {
    const requests = asArray(getData("crm_requests"));
    const customers = asArray(getData("crm_customers"));

    return SALES_REPS
        .filter(
            rep =>
                rep !== currentRepId &&
                !engineIsOnApprovedLeave(rep, requests)
        )
        .map(rep => ({
            id: rep,
            load: customers.filter(c => c.assignedTo === rep).length
        }))
        .sort((a, b) => a.load - b.load || a.id.localeCompare(b.id));
}

async function approveCallbackReassignment(requestId, newRepId, manager) {
    const requests = asArray(getData("crm_requests"));
    const request = requests.find(
        r => r.id === requestId && r.type === "Callback Reassignment"
    );

    if (!request) return { ok: false, error: "Request not found." };
    if (request.status !== "Pending") {
        return { ok: false, error: "This request has already been decided." };
    }

    const customers = asArray(getData("crm_customers"));
    const customer = customers.find(
        c => String(c.id) === String(request.customerId)
    );
    if (!customer) return { ok: false, error: "Customer record was not found." };

    const fromRep = customer.assignedTo;

    if (!newRepId || newRepId === fromRep || newRepId === request.currentSalesId) {
        return { ok: false, error: "Choose a different sales representative." };
    }
    if (!getEligibleReps(fromRep).some(rep => rep.id === newRepId)) {
        return {
            ok: false,
            error: "That representative is not available (for example, on leave)."
        };
    }

    const nowIso = new Date().toISOString();

    // 1) Move the customer in the DATABASE (the only place ownership can change).
    try {
        await flushSync();
        await API.post("/allocation-manager/callback-reassign", {
            customerId: String(request.customerId),
            toRepId: newRepId,
            requestId: String(request.id),
            reason: "Manager-approved callback reassignment"
        });
    } catch (e) {
        return {
            ok: false,
            error: e?.response?.data?.message || "Could not reassign the customer."
        };
    }

    // 2) Move this customer's open follow-ups / callbacks to the new rep.
    saveData(
        "crm_followups",
        asArray(getData("crm_followups")).map(f => {
            if (String(f.customerId) !== String(request.customerId)) return f;
            const stillOpen = isCustomerCallback(f)
                ? isCallbackOpen(f)
                : f.status !== "Completed";
            if (!stillOpen) return f;
            return {
                ...f,
                salesId: newRepId,
                hourAckFor: null,
                dueAckFor: null,
                ownerHistory: [
                    ...asArray(f.ownerHistory),
                    { from: f.salesId, to: newRepId, at: nowIso, by: manager.id, requestId: request.id }
                ]
            };
        })
    );

    // 3) Mark the request approved. (The allocation log is written by the server.)
    saveData(
        "crm_requests",
        requests.map(r =>
            r.id === requestId
                ? {
                    ...r,
                    status: "Approved",
                    approvedBy: manager.id,
                    approvedByName: manager.name,
                    approvedAt: nowIso,
                    decidedAt: nowIso,
                    previousSalesId: fromRep || null,
                    newSalesId: newRepId
                }
                : r
        )
    );

    // 4) Reload customers + log from the database so every screen shows the new owner.
    try { await flushSync(); await refreshFromDatabase(); } catch (e) { console.error(e); }

    return { ok: true };
}

function rejectCallbackReassignment(requestId, reason, manager) {
    const cleanReason = String(reason || "").trim();

    if (!cleanReason) {
        return { ok: false, error: "Please enter a rejection reason." };
    }

    const requests = asArray(getData("crm_requests"));
    const request = requests.find(
        r => r.id === requestId && r.type === "Callback Reassignment"
    );

    if (!request) return { ok: false, error: "Request not found." };

    if (request.status !== "Pending") {
        return { ok: false, error: "This request has already been decided." };
    }

    const nowIso = new Date().toISOString();

    saveData(
        "crm_requests",
        requests.map(r =>
            r.id === requestId
                ? {
                    ...r,
                    status: "Rejected",
                    rejectionReason: cleanReason,
                    rejectedBy: manager.id,
                    rejectedByName: manager.name,
                    rejectedAt: nowIso,
                    decidedAt: nowIso
                }
                : r
        )
    );

    return { ok: true };
}

// Read-only list of the callback history, used inside the Manager cards.
function CallbackHistoryList({ history }) {
    const entries = asArray(history);

    if (entries.length === 0) {
        return <p className="text-sm text-slate-500">No history recorded.</p>;
    }

    let rescheduleNumber = 0;

    return (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm text-left min-w-[520px]">
                <thead className="bg-slate-50 text-slate-500">
                    <tr>
                        <th className="p-3">Event</th>
                        <th className="p-3">Previous Time</th>
                        <th className="p-3">New / Scheduled Time</th>
                        <th className="p-3">Reason</th>
                    </tr>
                </thead>

                <tbody>
                    {entries.map((entry, index) => {
                        let label = "Original schedule";

                        if (entry.type === "Customer Reschedule") {
                            rescheduleNumber += 1;
                            label = `Customer reschedule ${rescheduleNumber}`;
                        } else if (entry.type === "Internal Change") {
                            label = "Internal schedule change (not counted)";
                        }

                        return (
                            <tr key={index} className="border-t border-slate-100 align-top">
                                <td className="p-3 font-semibold text-slate-800">
                                    {label}
                                </td>

                                <td className="p-3 text-slate-600 whitespace-nowrap">
                                    {entry.previousDueAt
                                        ? formatCallbackTime(entry.previousDueAt)
                                        : "—"}
                                </td>

                                <td className="p-3 text-slate-600 whitespace-nowrap">
                                    {formatCallbackTime(entry.dueAt)}
                                </td>

                                <td className="p-3 text-slate-600 break-words">
                                    {entry.reason || "—"}
                                </td>
                            </tr>
                        );
                    })}
                </tbody>
            </table>
        </div>
    );
}

// One compact table row. The details panel is shown OUTSIDE the table
// (see ReassignmentTable) so the table never has to scroll sideways.
function ReassignmentRow({ request, isOpen, viewing, onView, onApprove, onReject }) {
    const customer =
        asArray(getData("crm_customers")).find(
            c => String(c.id) === String(request.customerId)
        ) || null;

    const currentOwner = customer ? customer.assignedTo : request.currentSalesId;
    const isPending = request.status === "Pending";

    const statusStyle =
        request.status === "Approved"
            ? "bg-green-100 text-green-700"
            : request.status === "Rejected"
            ? "bg-red-100 text-red-700"
            : "bg-yellow-100 text-yellow-700";

    const score =
        request.propensity === null || request.propensity === undefined
            ? null
            : Number(request.propensity);

    const scoreStyle =
        score === null
            ? "bg-slate-100 text-slate-700"
            : score >= 75
            ? "bg-green-100 text-green-700"
            : score >= 50
            ? "bg-yellow-100 text-yellow-700"
            : "bg-red-100 text-red-700";

    const initials = String(request.customerName || "C")
        .split(" ")
        .map(word => word[0])
        .slice(0, 2)
        .join("")
        .toUpperCase();

    return (
        <tr
            className={`border-t border-slate-100 align-middle ${
                isOpen ? "bg-blue-50/60" : "hover:bg-slate-50/70"
            }`}
        >
            <td className="p-3">
                <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full brand-gradient text-xs font-bold text-white">
                        {initials}
                    </div>

                    <div className="min-w-0">
                        <p className="font-semibold text-slate-900 truncate">
                            {request.customerName}
                        </p>
                        <p className="text-xs text-slate-500">
                            {request.customerId}
                        </p>
                    </div>
                </div>
            </td>

            <td className="p-3 text-slate-600 text-xs">
                {formatCallbackTime(request.createdAt)}
            </td>

            <td className="p-3 text-slate-700 text-xs">
                {repLabel(currentOwner)}
            </td>

            <td className="p-3">
                <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${scoreStyle}`}>
                    {score === null ? "N/A" : `${score}%`}
                </span>
            </td>

            <td className="p-3 text-slate-600 text-xs">
                {formatCallbackTime(request.originalCallbackAt)}
            </td>

            <td className="p-3 text-slate-600 text-xs">
                {formatCallbackTime(request.latestCallbackAt)}
            </td>

            <td className="p-3 text-center">
                <span className="px-2.5 py-1 rounded-full text-xs font-bold bg-red-100 text-red-700">
                    {request.customerRescheduleCount}
                </span>
            </td>

            <td className="p-3">
                <span className={`px-2.5 py-1 rounded-full text-xs font-semibold ${statusStyle}`}>
                    {request.status}
                </span>
            </td>

            <td className="p-3">
                <div className="flex flex-wrap gap-1.5">
                    <button
                        type="button"
                        onClick={onView}
                        className="flex items-center gap-1 bg-sky-100 text-sky-700 px-2.5 py-1.5 rounded-lg text-xs font-semibold"
                    >
                        {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                        {isOpen ? "Hide" : "View"}
                    </button>

                    {isPending && !viewing && (
                        <>
                            <button
                                type="button"
                                onClick={onApprove}
                                className="bg-green-600 hover:bg-green-700 text-white px-2.5 py-1.5 rounded-lg text-xs font-semibold"
                            >
                                Approve
                            </button>

                            <button
                                type="button"
                                onClick={onReject}
                                className="bg-red-600 hover:bg-red-700 text-white px-2.5 py-1.5 rounded-lg text-xs font-semibold"
                            >
                                Reject
                            </button>
                        </>
                    )}
                </div>
            </td>
        </tr>
    );
}

// Full-width details panel for the selected request (not inside the table).
function ReassignmentDetails({ request, manager, onChanged, onClose, initialMode }) {
    const [mode, setMode] = useState(initialMode || null); // null | "approve" | "reject"
    const viewOnly = !initialMode; // View: callback details only
    const [targetRep, setTargetRep] = useState("");
    const [rejectReason, setRejectReason] = useState("");
    const [error, setError] = useState("");

    const customer =
        asArray(getData("crm_customers")).find(
            c => String(c.id) === String(request.customerId)
        ) || null;

    const currentOwner = customer ? customer.assignedTo : request.currentSalesId;
    const eligible = getEligibleReps(currentOwner);
    const isPending = request.status === "Pending";

    // Pre-select the least-loaded rep when opened straight into Approve.
    useEffect(() => {
        if (initialMode === "approve" && eligible.length > 0) {
            setTargetRep(eligible[0].id);
        }
    }, []);

  async function confirmApprove() {
    const result = await approveCallbackReassignment(request.id, targetRep, manager);

    if (!result.ok) {
        setError(result.error);
        return;
    }

    setMode(null);
    onChanged();
}

    function confirmReject() {
        const result = rejectCallbackReassignment(
            request.id,
            rejectReason,
            manager
        );

        if (!result.ok) {
            setError(result.error);
            return;
        }

        setMode(null);
        onChanged();
    }

    return (
        <div className="bg-white rounded-2xl card-shadow border border-blue-200 overflow-hidden cb-fade-in">

            {/* HEADER */}
            <div className="flex items-center justify-between gap-3 px-5 py-3 bg-blue-50 border-b border-blue-100">
                <div className="min-w-0">
                    <p className="font-bold text-slate-900 truncate">
                        {request.customerName}
                        <span className="ml-2 text-xs font-normal text-slate-500">
                            {request.customerId}
                        </span>
                    </p>
                    <p className="text-xs text-slate-500">
                        {viewOnly ? "Callback details" : initialMode === "approve" ? "Approve request" : "Reject request"}
                    </p>
                </div>

                <button
                    type="button"
                    onClick={onClose}
                    className="text-slate-500 hover:text-slate-800 text-2xl leading-none"
                    aria-label="Close details"
                >
                    ×
                </button>
            </div>

            <div className="p-5 space-y-5">

                {viewOnly && (
                    <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-800 mb-2">
                            Callback details ({asArray(request.callbackHistory).length})
                        </p>
                        <CallbackHistoryList history={request.callbackHistory} />
                    </div>
                )}

                {viewOnly && request.status === "Approved" && (
                    <div className="rounded-xl bg-green-50 border border-green-200 p-3 text-sm text-green-800">
                        Approved by {request.approvedByName || request.approvedBy} on{" "}
                        {formatCallbackTime(request.approvedAt)}. Moved from{" "}
                        <b>{repLabel(request.previousSalesId)}</b> to{" "}
                        <b>{repLabel(request.newSalesId)}</b>.
                    </div>
                )}

                {viewOnly && request.status === "Rejected" && (
                    <div className="rounded-xl bg-red-50 border border-red-200 p-3 text-sm text-red-800 break-words">
                        Rejected by {request.rejectedByName || request.rejectedBy} on{" "}
                        {formatCallbackTime(request.rejectedAt)}. Reason:{" "}
                        {request.rejectionReason}
                    </div>
                )}

                {isPending && mode === "approve" && (
                    <div className="border border-green-200 bg-green-50/40 rounded-xl p-4 space-y-3 cb-fade-in">
                        {eligible.length === 0 ? (
                            <p className="text-sm text-red-700">
                                No other sales representative is available right
                                now (all others are on leave). Try again later or
                                reject the request.
                            </p>
                        ) : (
                            <>
                                <label className="block text-sm font-medium">
                                    Assign customer to
                                </label>

                                <select
                                    value={targetRep}
                                    onChange={e => setTargetRep(e.target.value)}
                                    className="border p-2 rounded-lg w-full bg-white"
                                >
                                    {eligible.map(rep => (
                                        <option key={rep.id} value={rep.id}>
                                            {repLabel(rep.id)} — {rep.load} customers
                                        </option>
                                    ))}
                                </select>

                                <p className="text-xs text-slate-500">
                                    Pending callbacks move to the new
                                    representative. All call history and callback
                                    history are kept.
                                </p>
                            </>
                        )}

                        <div className="flex flex-wrap gap-3">
                            {eligible.length > 0 && (
                                <button
                                    type="button"
                                    onClick={confirmApprove}
                                    className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg text-sm font-semibold"
                                >
                                    Confirm Approval
                                </button>
                            )}

                            <button
                                type="button"
                                onClick={() => setMode(null)}
                                className="border bg-white px-4 py-2 rounded-lg text-sm"
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                )}

                {isPending && mode === "reject" && (
                    <div className="border border-red-200 bg-red-50/40 rounded-xl p-4 space-y-3 cb-fade-in">
                        <label className="block text-sm font-medium">
                            Rejection reason (required)
                        </label>

                        <textarea
                            value={rejectReason}
                            onChange={e => setRejectReason(e.target.value)}
                            maxLength={500}
                            className="border p-2 rounded-lg w-full min-h-20 bg-white"
                            placeholder="Why should the current representative keep this customer?"
                        />

                        <div className="flex flex-wrap gap-3">
                            <button
                                type="button"
                                onClick={confirmReject}
                                className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-lg text-sm font-semibold"
                            >
                                Confirm Rejection
                            </button>

                            <button
                                type="button"
                                onClick={() => setMode(null)}
                                className="border bg-white px-4 py-2 rounded-lg text-sm"
                            >
                                Cancel
                            </button>
                        </div>
                    </div>
                )}

                {error && (
                    <div className="bg-red-50 text-red-700 p-3 rounded-lg text-sm">
                        {error}
                    </div>
                )}

            </div>
        </div>
    );
}

function ReassignmentTable({ requests, manager, onChanged }) {
    // { id, mode, nonce } - nonce makes the panel reset on every click.
    const [open, setOpen] = useState(null);

    function view(request) {
        setOpen(prev =>
            prev && prev.id === request.id && prev.mode === null
                ? null
                : { id: request.id, mode: null, nonce: Date.now() }
        );
    }

    function act(request, mode) {
        setOpen({ id: request.id, mode, nonce: Date.now() });
    }

    return (
        <div className="space-y-4">

            <div className="bg-white rounded-2xl card-shadow border border-slate-200 overflow-x-auto">
                <table className="w-full text-sm text-left table-fixed min-w-[960px]">
                    <colgroup>
    <col style={{ width: "200px" }} />
    <col style={{ width: "120px" }} />
    <col style={{ width: "170px" }} />
    <col style={{ width: "110px" }} />
    <col style={{ width: "130px" }} />
    <col style={{ width: "130px" }} />
    <col style={{ width: "80px" }} />
    <col style={{ width: "100px" }} />
    <col style={{ width: "200px" }} />
</colgroup>

                    <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                        <tr>
                            <th className="p-3">Customer</th>
                            <th className="p-3">Requested</th>
                            <th className="p-3">Current Rep</th>
                            <th className="p-3">Propensity</th>
                            <th className="p-3">Original Callback</th>
                            <th className="p-3">Latest Callback</th>
                            <th className="p-3 text-center">Resched.</th>
                            <th className="p-3">Status</th>
                            <th className="p-3">Actions</th>
                        </tr>
                    </thead>

                    <tbody>
                        {requests.map(request => {
                            const isOpen = Boolean(open && open.id === request.id);

                            return (
                                <Fragment key={request.id}>
                                    <ReassignmentRow
                                        request={request}
                                        isOpen={isOpen}
                                        viewing={isOpen && open.mode === null}
                                        onView={() => view(request)}
                                        onApprove={() => act(request, "approve")}
                                        onReject={() => act(request, "reject")}
                                    />

                                    {isOpen && (
                                        <tr className="border-t border-slate-100 bg-slate-50">
                                            <td colSpan={9} className="p-4">
                                                <ReassignmentDetails
                                                    key={`${request.id}-${open.nonce}`}
                                                    request={request}
                                                    manager={manager}
                                                    initialMode={open.mode}
                                                    onClose={() => setOpen(null)}
                                                    onChanged={() => {
                                                        onChanged();
                                                    }}
                                                />
                                            </td>
                                        </tr>
                                    )}
                                </Fragment>
                            );
                        })}
                    </tbody>
                </table>
            </div>

        </div>
    );
}

function CallbackReassignmentPanel({ user, onChanged }) {
    const [requests, setRequests] = useState(() =>
        asArray(getData("crm_requests")).filter(
            r => r.type === "Callback Reassignment"
        )
    );

    function reload() {
        setRequests(
            asArray(getData("crm_requests")).filter(
                r => r.type === "Callback Reassignment"
            )
        );

        if (onChanged) onChanged();
    }

    const sorted = [...requests].sort(
        (a, b) => new Date(b.createdAt) - new Date(a.createdAt)
    );

    const pending = sorted.filter(r => r.status === "Pending");
    const decided = sorted.filter(r => r.status !== "Pending");

    const summary = [
        ["Pending", pending.length],
        ["Approved", decided.filter(r => r.status === "Approved").length],
        ["Rejected", decided.filter(r => r.status === "Rejected").length]
    ];

    return (
        <div className="space-y-6">

            {/* HERO */}
            <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-slate-950 via-blue-900 to-blue-700 p-7 text-white shadow-lg">
                <div className="absolute -right-10 -top-16 h-48 w-48 rounded-full bg-white opacity-5" />

                <div className="relative flex items-center gap-4">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/15">
                        <RefreshCw size={24} />
                    </div>

                    <div>
                        <h2 className="text-2xl font-bold">
                            Callback Reassignment Requests
                        </h2>

                        <p className="mt-1 text-sm text-blue-100">
                            Customers who asked to reschedule their callback more
                            than 3 times. Nothing is transferred until you approve.
                        </p>
                    </div>
                </div>
            </div>

            {/* OVERVIEW */}
            <div className="grid sm:grid-cols-3 gap-4">
                {summary.map(([label, value]) => (
                    <div
                        key={label}
                        className="bg-white p-5 rounded-2xl card-shadow"
                    >
                        <p className="text-sm text-slate-500">{label}</p>
                        <p className="text-3xl font-bold mt-2">{value}</p>
                    </div>
                ))}
            </div>

            {/* PENDING */}
            <div className="flex items-center justify-between">
                <h3 className="text-lg font-bold text-slate-900">
                    Pending Requests
                </h3>

                <span className="bg-yellow-100 text-yellow-700 px-3 py-1 rounded-full text-sm font-semibold">
                    {pending.length}
                </span>
            </div>

            {pending.length === 0 ? (
                <div className="bg-white rounded-2xl p-10 text-center card-shadow border border-dashed border-slate-300">
                    <CheckCircle size={32} className="mx-auto text-green-500 mb-3" />
                    <p className="font-semibold text-slate-900">All caught up</p>
                    <p className="text-sm text-slate-500 mt-1">
                        No pending reassignment requests.
                    </p>
                </div>
            ) : (
                <ReassignmentTable
                    requests={pending}
                    manager={user}
                    onChanged={reload}
                />
            )}

            {/* DECIDED */}
            {decided.length > 0 && (
                <>
                    <div className="flex items-center justify-between pt-2">
                        <h3 className="text-lg font-bold text-slate-900">
                            Decided Requests
                        </h3>

                        <span className="bg-slate-100 text-slate-700 px-3 py-1 rounded-full text-sm font-semibold">
                            {decided.length}
                        </span>
                    </div>

                    <ReassignmentTable
                        requests={decided}
                        manager={user}
                        onChanged={reload}
                    />
                </>
            )}
        </div>
    );
}

// ======================================
// MISSED CALLBACKS
// ======================================

// A callback is "Missed" if the rep did not attend it within this time
// after the scheduled time. (Temporarily set it to 2 * 60 * 1000 to test.)
const MISSED_GRACE_MS = 60 * 60 * 1000;

// Marks open callbacks of one rep as Missed when they are too late.
// - never touches customerRescheduleCount
// - skips the callback that is currently being attended (protectedId)
// - writes to storage only if something really changed
// Returns true if at least one callback was marked.
function markMissedCallbacks(salesId, protectedId) {
    const stored = getData("crm_followups");
    const all = Array.isArray(stored) ? stored : [];
    const nowMs = Date.now();
    const nowIso = new Date().toISOString();
    let changed = false;

    const updated = all.map(f => {
        if (String(f.salesId) !== String(salesId)) return f;

        if (
            protectedId !== null &&
            protectedId !== undefined &&
            f.id === protectedId
        ) {
            return f;
        }

        if (!isCallbackOpen(f)) return f;

        const due = new Date(f.dueAt);
        if (Number.isNaN(due.getTime())) return f;

        if (nowMs - due.getTime() < MISSED_GRACE_MS) return f;

        changed = true;

        return {
            ...f,
            status: "Closed",
            callbackStatus: CALLBACK_STATUS.MISSED,
            missedAt: nowIso
        };
    });

    if (changed) saveData("crm_followups", updated);

    return changed;
}
const menuItems = {
    Sales: [
       
        { name: "My Customers", icon: Users },
        { name: "AI Live Assist", icon: BrainCircuit },
        { name: "AI Call Recap", icon: Sparkles },
        { name: "Follow-ups", icon: CalendarDays },
        { name: "Leave Requests", icon: ClipboardList },
        { name: "Performance", icon: BarChart3 },
        
    ],

    Manager: [
        
        { name: "Customer Management", icon: Users },
        { name: "Upload Customer Data", icon: Upload },
        { name: "Customer Allocation", icon: Users },
        { name: "Team Performance", icon: BarChart3 },
        { name: "Sales Requests", icon: ClipboardList },
                { name: "Callback Reassignments", icon: RefreshCw },
        { name: "Pipeline Requests", icon: Layers },
        { name: "Dashboard", icon: BrainCircuit },
        { name: "AI History", icon: History },
        { name: "Intent Verification", icon: ClipboardCheck },
    ],

    Admin: [
        { name: "Overview", icon: LayoutDashboard },
        { name: "User Management", icon: Users },
        { name: "Activity Logs", icon: ClipboardList },
        { name: "Reports", icon: BarChart3 },
        { name: "Settings", icon: Settings }
    ],

    "Super Admin": [
        { name: "Overview", icon: LayoutDashboard },
        { name: "Pipeline Approvals", icon: CheckCircle },
        { name: "User Management", icon: Users },
        { name: "Organization Reports", icon: BarChart3 },
        { name: "System Settings", icon: Settings }
    ]
};

// ======================================
// DASHBOARD PAGE
// ======================================

function DashboardPage({ user, onLogout }) {
    const [active, setActive] = useState(() => (menuItems[user.role] || [])[0]?.name || "Overview");
    const [sidebarOpen, setSidebarOpen] = useState(true);
    
    // Callback the rep chose to attend from the reminder popup (null = none).
    const [attendCallback, setAttendCallback] = useState(null);
    
    // Callback currently being rescheduled (null = none) and a counter
    // used to refresh the Follow-ups page after a reschedule.
    const [rescheduleItem, setRescheduleItem] = useState(null);
    const [followupVersion, setFollowupVersion] = useState(0);
    
    // Message shown after a Manager reassignment request is created.
    const [callbackNotice, setCallbackNotice] = useState("");

    // Forget the pending "attend" when the rep leaves My Customers.
    useEffect(() => {
        if (active !== "My Customers") {
            setAttendCallback(null);
        }
    }, [active]);

    const [customers, setCustomers] = useState(
        getData("crm_customers")
    );

    // Daily call limit of every rep (30 per rep, also when a teammate is on leave)
    const [dailyLimits, setDailyLimits] = useState(null);

    // AUTOMATIC ALLOCATION SCANNING (startup, every 3 hours, midnight return check)
    useEffect(() => {
        const loadLimits = () =>
            fetchDailyLimits().then(d => { if (d) setDailyLimits(d); });

        const refresh = () => {
            setCustomers(getData("crm_customers"));
            loadLimits();
        };
        window.addEventListener("crm-customers-updated", refresh);

        loadLimits();

        scanAllocations("startup");
        const every3h = setInterval(
            () => scanAllocations("scheduled"),
            SCAN_INTERVAL_MS
        );

        let midnight;
        const armMidnight = () => {
            const n = new Date();
            const next = new Date(
                n.getFullYear(), n.getMonth(), n.getDate() + 1, 0, 0, 5
            );
            midnight = setTimeout(() => {
                scanAllocations("rep-returned");
                armMidnight();
            }, next - n);
        };
        armMidnight();

        return () => {
            window.removeEventListener("crm-customers-updated", refresh);
            clearInterval(every3h);
            clearTimeout(midnight);
        };
    }, []);

    const [followups] = useState(
        getData("crm_followups")
    );

    const [requests] = useState(
        getData("crm_requests")
    );

    const [pipelines] = useState(
        getData("crm_pipelines")
    );

    const myCustomers = customers.filter(
        c => c.assignedTo === user.id
    );

    const highPropensity = myCustomers.filter(
        c => c.propensity >= 75
    );

    // Today's call list for this rep (top customers by propensity, within the daily limit)
    const myLimit = limitFor(dailyLimits, user.id);
    const callPlan = buildCallList(customers, user.id, myLimit);
    // Today's top-priority customers (highest propensity, within the daily limit)
// buildCallList already returns them as callPlan.list
const attendCustomer = attendCallback
    ? myCustomers.find(c => String(c.id) === String(attendCallback.customerId))
    : null;

// Keep the customer chosen from a callback reminder, otherwise the call box
// would not open if that customer is outside today's top list.
const todaysCustomers =
    attendCustomer &&
    !callPlan.list.some(c => String(c.id) === String(attendCustomer.id))
        ? [...callPlan.list, attendCustomer]
        : callPlan.list;
    const absentReps = (dailyLimits?.reps || []).filter(r => !r.available);
    const iAmCovering = Boolean(
        dailyLimits?.reps?.find(r => r.id === user.id)?.covering
    );
    const iAmOnLeave = dailyLimits?.reps?.find(r => r.id === user.id)?.available === false;

    const converted = myCustomers.filter(
        c => c.lastCallOutcome === "Sale"
    );

    const pendingFollowups = followups.filter(
        f => f.salesId === user.id && f.status === "Pending"
    );

    const teamMembers = [
        { id: "S001", name: "Sales Representative 1" },
        { id: "S002", name: "Sales Representative 2" }
    ];

    const isManager = user.role === "Manager";
    const isSales = user.role === "Sales";
    const isAdmin = user.role === "Admin";
    const isSuper = user.role === "Super Admin";

          function handleCallbackAttend(item) {
    if (isUnderManagerReview(item.customerId)) {
        setCallbackNotice(
            "This customer is waiting for Manager review. You cannot call until the Manager decides."
        );
        return;
    }

    setAttendCallback({
        followupId: item.id,
        customerId: item.customerId
    });
    setActive("My Customers");
}

        function handleCallbackReschedule(item) {
        setRescheduleItem(item);
    }
    function refreshCustomers() {
        setCustomers(getData("crm_customers"));
    }

    function renderOverview() {
        let stats = [];

        if (isSales) {
            stats = [
                ["My Customers", myCustomers.length, Users],
                [
                    "Customers to Call Today",
                    callPlan.remaining,
                    Phone,
                    `${callPlan.called} of ${callPlan.total} called · daily limit ${myLimit}`
                ],
                ["High Propensity", highPropensity.length, Target],
                ["Pending Follow-ups", pendingFollowups.length, CalendarDays],
                ["Conversions", converted.length, CheckCircle]
            ];
        } else if (isManager) {
            stats = [
                ["Total Customers", customers.length, Users],
                ["Sales Representatives", teamMembers.length, Users],
                ["Pending Requests", requests.length, ClipboardList],
                ["Pipeline Requests", pipelines.length, Layers]
            ];
        } else {
            stats = [
                ["Total Users", 5, Users],
                ["Total Customers", customers.length, Users],
                ["Pending Requests", requests.length, ClipboardList],
                ["System Status", "Active", CheckCircle]
            ];
        }

        return (
            <>
                <div className="mb-7">
                    <h2 className="text-2xl font-bold text-slate-900">
                        Welcome, {user.name}
                    </h2>

                    <p className="text-slate-500 mt-1">
                        Here's your {user.role.toLowerCase()} overview.
                    </p>
                </div>

              

                {isSales && iAmOnLeave && (
                    <div className="mb-5 rounded-xl bg-slate-100 border border-slate-200 text-slate-700 text-sm p-4">
                        You are on approved leave today. Your customers are covered by your teammate.
                    </div>
                )}

                <div className={`grid sm:grid-cols-2 ${isSales ? "xl:grid-cols-5" : "xl:grid-cols-4"} gap-5`}>
                    {stats.map(([label, value, Icon, note]) => (
                        <div
                            key={label}
                            className="bg-white rounded-2xl p-5 card-shadow"
                        >
                            <div className="flex justify-between items-center">
                                <div className="bg-blue-50 text-blue-600 p-3 rounded-xl">
                                    <Icon size={23} />
                                </div>

                                <span className="text-xs text-slate-400">
                                    Overview
                                </span>
                            </div>

                            <h3 className="text-3xl font-bold mt-5">
                                {value}
                            </h3>

                            <p className="text-slate-500 text-sm mt-1">
                                {label}
                            </p>

                            {note && (
                                <p className="text-xs text-slate-400 mt-1">
                                    {note}
                                </p>
                            )}
                        </div>
                    ))}
                </div>

                {isSales && (
    <CustomerTable customers={myCustomers} />
)}

                {isManager && (
                    <div className="bg-white rounded-2xl p-5 mt-7 card-shadow">
                        <h3 className="text-lg font-bold text-slate-900 mb-4">
                            Team Overview
                        </h3>

                        {teamMembers.map(member => {
                            const info = dailyLimits?.reps?.find(r => r.id === member.id);
                            const limit = limitFor(dailyLimits, member.id);
                            const plan = buildCallList(customers, member.id, limit);

                            return (
                                <div
                                    key={member.id}
                                    className="flex flex-wrap justify-between gap-2 border-b py-3"
                                >
                                    <span>
                                        {member.name}
                                        {info && info.available === false && (
                                            <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-red-100 text-red-700">
                                                On leave
                                            </span>
                                        )}
                                        {info?.covering && (
                                            <span className="ml-2 px-2 py-0.5 rounded-full text-xs bg-amber-100 text-amber-700">
                                                Teammate on leave
                                            </span>
                                        )}
                                    </span>

                                    <span className="text-slate-500">
                                        {customers.filter(
                                            c => c.assignedTo === member.id
                                        ).length} customers · {plan.total} to call today (limit {limit})
                                    </span>
                                </div>
                            );
                        })}
                    </div>
                )}
            </>
        );
    }

   function renderCustomers() {
    if (isManager) {
        return <CustomerTable customers={customers} />;
    }

    return (
        <CustomerTable
            customers={todaysCustomers}   // was: myCustomers
            showCallActions={isSales}
            onRefresh={refreshCustomers}
            user={user}
            attendCallback={attendCallback}
            onAttendDone={() => setAttendCallback(null)}
        />
    );
}

    function renderContent() {
        if (active === "Overview") {
            return renderOverview();
        }

        if (
            active === "My Customers" ||
            active === "Customer Management"
        ) {
            return renderCustomers();
        }

        if (active === "Customer Allocation") {
            return (
                <AllocationPanel
                    customers={customers}
                    limits={dailyLimits}
                    onRefresh={refreshCustomers}
                />
            );
        }

        if (active === "Sales Requests") {
            return <RequestsPanel />;
        }

        if (active === "Pipeline Requests") {
    return <PipelinePanel user={user} />;
}

if (active === "Pipeline Approvals" && isSuper) {
    return <PipelineApprovalPanel />;
}

        if (active === "Upload Customer Data") {
            return (
                <UploadPanel onRefresh={refreshCustomers} user={user} />
            );
        }

        if (active === "AI Live Assist") {
            return <AIAssistant customers={myCustomers} />;
        }

        if (active === "AI Call Recap") {
            return <AIAssistant2 customers={myCustomers} user={user} />;
        }

        if (active === "AI History" && isManager) {
            return <AIHistoryPage />;
        }

        if (active === "Leave Requests") {
            return <LeavePanel user={user} />;
        }

        if (active === "Follow-ups") {
            return (
            <FollowupPanel
                key={followupVersion}
                user={user}
                onAttend={handleCallbackAttend}
                onCustomerReschedule={handleCallbackReschedule}
            />
        );
        }

   if (active === "Callback Reassignments" && isManager) {
        return (
            <CallbackReassignmentPanel
                user={user}
                onChanged={refreshCustomers}
            />
        );
    }
   if (active === "Intent Verification" && isManager) {
    return <IntentVerificationPanel user={user} />;
}

        if (
            active === "Performance" ||
            active === "Team Performance"
        ) {
            return (
                <PerformancePanel
                    customers={isManager ? customers : myCustomers}
                    user={user}
                />
            );
        }

        if (active === "Dashboard") {
            return <InsightsPanel customers={customers} />;
        }

        if (active === "User Management") {
            return <UserPanel />;
        }

        if (
            active === "Pipeline Approvals" ||
            active === "Activity Logs" ||
            active === "Reports" ||
            active === "Organization Reports" ||
            active === "System Settings" ||
            active === "Settings"
        ) {
            return (
                <GenericPanel
                    title={active}
                    role={user.role}
                />
            );
        }

        return (
            <GenericPanel
                title={active}
                role={user.role}
            />
        );
    }

    const items = menuItems[user.role] || [];

    return (
            <div className="h-screen overflow-hidden flex bg-slate-50">
            <aside
    className={`bg-slate-950 text-white flex flex-col transition-all h-screen shrink-0 ${
        sidebarOpen ? "w-64" : "w-20"
    }`}
>

                <div className="p-4 border-b border-slate-800 flex items-center gap-3 shrink-0">
                    <div className="brand-gradient p-2 rounded-lg">
                        <BrainCircuit size={24} />
                    </div>

                    {sidebarOpen && (
                        <span className="font-bold text-lg">
                            SalesAI CRM
                        </span>
                    )}
                </div>

                <div className="p-3 flex-1 min-h-0 overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">

                    {sidebarOpen && (
                        <p className="text-xs uppercase text-slate-500 mb-4">
                            {user.role} Workspace
                        </p>
                    )}

                    <nav className="space-y-1">
                        {items.map(item => {
                            const Icon = item.icon;

                            return (
                                <button
                                    key={item.name}
                                    onClick={() => setActive(item.name)}
                                    title={item.name}
                                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-left ${
                                        active === item.name
                                            ? "brand-gradient-nav"
                                            : "text-slate-300 hover:bg-slate-800"
                                    }`}
                                >
                                    <Icon size={19} className="shrink-0" />

                                    {sidebarOpen && item.name}
                                </button>
                            );
                        })}
                    </nav>
                </div>

                <div className="p-3 border-t border-slate-800 shrink-0">
                    <button
                        onClick={onLogout}
                        className="flex items-center gap-3 text-red-300 p-3 w-full"
                    >
                        <LogOut size={19} />

                        {sidebarOpen && "Logout"}
                    </button>
                </div>

            </aside>

            <main className="flex-1 min-w-0 h-screen overflow-y-auto">

                <header className="bg-white border-b px-5 md:px-8 py-4 flex items-center justify-between sticky top-0 z-30">
                    <div className="flex items-center gap-4">
                        <button
                            onClick={() => setSidebarOpen(!sidebarOpen)}
                        >
                            <Menu size={22} />
                        </button>

                        <div>
                            <h1 className="font-bold text-xl">
                                {active}
                            </h1>

                            <p className="text-xs text-slate-500">
                                SalesAI Management Platform
                            </p>
                        </div>
                    </div>

                    <div className="flex items-center gap-4">
                        <Bell size={20} className="text-slate-500" />

                        <div className="text-right hidden sm:block">
                            <p className="text-sm font-semibold">
                                {user.name}
                            </p>

                            <p className="text-xs text-slate-500">
                                {user.role}
                            </p>
                        </div>

                        <div className="bg-blue-100 text-blue-700 rounded-full w-10 h-10 flex items-center justify-center font-bold">
                            {user.name.charAt(0)}
                        </div>
                    </div>

                </header>

                <section className="p-5 md:p-8">
                    {renderContent()}
                                        {isSales && !rescheduleItem && (
                        <CallbackReminderHost
                            user={user}
                            onAttend={handleCallbackAttend}
                            onReschedule={handleCallbackReschedule}
                            protectedId={attendCallback ? attendCallback.followupId : null}
                            onMissed={() => setFollowupVersion(v => v + 1)}
                        />
                    )}

                    {isSales && rescheduleItem && (
                        <CallbackRescheduleModal
                            item={rescheduleItem}
                            user={user}
                            onClose={() => setRescheduleItem(null)}
                                                        onSaved={(savedItem, info) => {
                                setRescheduleItem(null);
                                setFollowupVersion(v => v + 1);

                                if (info && info.reassignmentRequested) {
                                    setCallbackNotice(
                                        "This customer has now asked to reschedule more than 3 times. A reassignment request has been sent to the Manager. The customer has NOT been transferred automatically - the Manager will decide."
                                    );
                                }
                            }}
                        />
                    )}

                    {isSales && callbackNotice && (
                        <CallbackNoticeModal
                            message={callbackNotice}
                            onClose={() => setCallbackNotice("")}
                        />
                    )}
                    
                
                </section>

            </main>
        </div>
    );
}

// ======================================
// CALL OUTCOME HELPERS
// ======================================
// Customers are counted by the outcome of their LATEST call (not by the status field).
// A customer who has not been called yet is counted as "Not Called".
const CALL_OUTCOMES = [
    "Sale",
    "Interested",
    "Callback Requested",
    "No Answer",
    "Not Interested",
    "Not Called"
];

function outcomeOf(customer) {
    return customer?.lastCallOutcome || "Not Called";
}

function countByOutcome(list, outcome) {
    return list.filter(c => outcomeOf(c) === outcome).length;
}

// ---- Today's call / call history helpers ----
// A call counts as "today" when its saved date is the same calendar day as now.
function isSameDay(dateValue, reference = new Date()) {
    if (!dateValue) return false;

    const d = new Date(dateValue);

    return (
        !Number.isNaN(d.getTime()) &&
        d.getFullYear() === reference.getFullYear() &&
        d.getMonth() === reference.getMonth() &&
        d.getDate() === reference.getDate()
    );
}

// Calls of one customer, newest first.
function callsOfCustomer(logs, customerId) {
    return (Array.isArray(logs) ? logs : [])
        .filter(log => String(log.customerId) === String(customerId))
        .sort((a, b) => new Date(b.date) - new Date(a.date));
}

// Latest call made TODAY for this customer (or null).
function todaysCallOf(logs, customerId) {
    return (
        callsOfCustomer(logs, customerId).find(log => isSameDay(log.date)) ||
        null
    );
}

// Every call made BEFORE today (newest first).
function previousCallsOf(logs, customerId) {
    return callsOfCustomer(logs, customerId).filter(
        log => !isSameDay(log.date)
    );
}

// ======================================
// CUSTOMER TABLE
// ======================================
// Same email template for every customer. Name and product change per customer.
// >>> Put your real support mail id here <<<
const SUPPORT_EMAIL = "support@salesai.com";

const PRODUCT_INFO = {
    "personal loan": "quick approval, flexible repayment tenure and no collateral required",
    "home loan": "attractive interest rates, long repayment tenure and easy documentation",
    "car loan": "low interest rates, quick processing and flexible EMI options",
    "business loan": "fast funding to grow your business with flexible repayment options",
    "education loan": "support for your higher education with a comfortable repayment holiday",
    "credit card": "reward points, cashback offers and an interest-free credit period",
    "savings account": "easy banking with attractive interest and zero-hassle transactions",
    "fixed deposit": "assured returns with flexible tenure options"
};

function buildEmailTemplate(customer) {
    const product = String(customer.product_interest || "").trim();
    const info = PRODUCT_INFO[product.toLowerCase()];

    const productLine = product
        ? `We would like to tell you about our ${product}` +
          (info ? `, which offers ${info}.` : ".")
        : "We would like to tell you about the products and offers we have for you.";

    return {
        subject: product ? `${product} - we tried to reach you` : "We tried to reach you",
        greeting: `Dear ${customer.name},`,
        body:
            `Thank you for being a customer with us.\n\n` +
            `We tried reaching you by phone but were unable to connect.\n\n` +
            `${productLine}\n\n` +
            `Please call us back at a time that is convenient for you, ` +
            `or email us at ${SUPPORT_EMAIL} and we will be happy to help.`,
        closing: "Warm regards,\nSalesAI CRM Team"
    };
}


function CustomerTable({
    customers,
    showCallActions = false,
    onRefresh,
    user,
    attendCallback,
    onAttendDone
}) {
    const [selectedCustomer, setSelectedCustomer] = useState(null);
    const [notesCustomer, setNotesCustomer] = useState(null);
    // Customer whose full call history popup is open.
    const [historyCustomer, setHistoryCustomer] = useState(null);

    // Call logs: today's call drives Call Outcome / Call Notes,
    // earlier calls are shown in the History column.
    // Re-read whenever the customers list changes (a call was just saved).
    const callLogs = useMemo(
        () => getData("crm_call_logs") || [],
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [customers]
    );

    // "Attend Call" from a callback reminder: open the call box for that customer.
    useEffect(() => {
        if (showCallActions && attendCallback && attendCallback.customerId) {
            const target = customers.find(
                c => String(c.id) === String(attendCallback.customerId)
            );

            if (target) setSelectedCustomer(target);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [attendCallback]);

    const outcomeBadge = outcome =>
        outcome === "Sale"
            ? "bg-green-100 text-green-700"
            : outcome === "Interested"
            ? "bg-blue-100 text-blue-700"
            : outcome === "Callback Requested"
            ? "bg-purple-100 text-purple-700"
            : outcome === "Not Interested"
            ? "bg-red-100 text-red-700"
            : "bg-amber-100 text-amber-700";
    const [emailCustomer, setEmailCustomer] = useState(null);
const [emailDraft, setEmailDraft] = useState({ subject: "", message: "" });
const [emailEditing, setEmailEditing] = useState(false);

function openEmail(customer) {
    const mail = buildEmailTemplate(customer);

    setEmailDraft({
        subject: mail.subject,
        message: `${mail.greeting}\n\n${mail.body}\n\n${mail.closing}`
    });
    setEmailEditing(false);
    setEmailCustomer(customer);
}

function closeEmail() {
    setEmailCustomer(null);
    setEmailEditing(false);
}

function resetEmail() {
    const mail = buildEmailTemplate(emailCustomer);

    setEmailDraft({
        subject: mail.subject,
        message: `${mail.greeting}\n\n${mail.body}\n\n${mail.closing}`
    });
}

function sendEmail() {
    window.location.href =
        `mailto:${emailCustomer.email}` +
        `?subject=${encodeURIComponent(emailDraft.subject)}` +
        `&body=${encodeURIComponent(emailDraft.message)}`;

    closeEmail();
}
    return (
        <div className="bg-white rounded-2xl p-5 mt-7 card-shadow">

            <div className="flex justify-between items-center mb-5">
                <h3 className="text-lg font-bold text-slate-900">
                    Customer Priority List
                </h3>

                <span className="text-sm text-blue-600">
                    Highest propensity first
                </span>
            </div>

            {/* Scrolls sideways only on very narrow screens; on desktop it always fits */}
            <div className="overflow-x-auto rounded-xl border border-slate-100">
            <table className="w-full table-fixed text-sm text-left min-w-[980px]">
                <thead>
                    <tr className="bg-slate-50 text-slate-500 text-[11px] uppercase tracking-wider border-b border-slate-200">
                        <th className="px-3 py-3.5 font-semibold whitespace-nowrap">Customer</th>
                        <th className="px-3 py-3.5 font-semibold whitespace-nowrap">Propensity</th>
                        <th className="px-3 py-3.5 font-semibold whitespace-nowrap">Preferred Time</th>
                        <th className="px-3 py-3.5 font-semibold whitespace-nowrap text-center">Call Outcome</th>
                        <th className="px-3 py-3.5 font-semibold whitespace-nowrap text-center">Call Notes</th>
                        <th className="px-3 py-3.5 font-semibold whitespace-nowrap text-center">History</th>
                        {showCallActions && (
                            <th className="px-3 py-3.5 font-semibold whitespace-nowrap">Actions</th>
                        )}
                    </tr>
                </thead>

                <tbody className="divide-y divide-slate-100">
                    {[...customers]
                        .sort((a, b) => b.propensity - a.propensity)
                        .map(customer => {
                            const todayCall = todaysCallOf(callLogs, customer.id);
                            const previousCalls = previousCallsOf(callLogs, customer.id);
                            const underReview = isUnderManagerReview(customer.id);
                            return (
                                <tr
                                    key={customer.id}
                                    className="hover:bg-blue-50/40 transition-colors"
                                >
                                    {/* CUSTOMER */}
                                    <td className="px-3 py-3.5 align-middle">
                                        <span
                                            className="block font-semibold text-slate-900 truncate"
                                            title={customer.name}
                                        >
                                            {customer.name}
                                        </span>
                                    </td>

                                    {/* PROPENSITY */}
                                    <td className="px-3 py-3.5 align-middle">
                                        <span
                                            className={`inline-block px-2.5 py-1 rounded-full text-xs font-semibold ${
                                                customer.propensity >= 75
                                                    ? "bg-green-100 text-green-700"
                                                    : customer.propensity >= 50
                                                    ? "bg-yellow-100 text-yellow-700"
                                                    : "bg-red-100 text-red-700"
                                            }`}
                                        >
                                            {customer.propensity}%
                                        </span>
                                    </td>

                                    {/* PREFERRED TIME */}
                                    <td className="px-3 py-3.5 align-middle text-slate-600 leading-snug">
                                        {customer.preferredTime}
                                    </td>

                                    {/* CALL OUTCOME (today's call only) */}
                                    <td className="px-3 py-3.5 align-middle text-center">
                                        {todayCall ? (
                                            <div className="leading-tight flex flex-col items-center">
                                                <span
                                                    className={`inline-block px-2.5 py-1 rounded-full text-xs font-medium whitespace-nowrap ${outcomeBadge(todayCall.outcome)}`}
                                                >
                                                    {todayCall.outcome}
                                                </span>

                                                {todayCall.date && (
                                                    <p className="text-[11px] text-slate-400 mt-1.5">
                                                        {new Date(todayCall.date).toLocaleString(undefined, {
                                                            day: "numeric",
                                                            month: "short",
                                                            hour: "numeric",
                                                            minute: "2-digit"
                                                        })}
                                                    </p>
                                                )}
                                            </div>
                                        ) : (
                                            <span className="block text-center text-slate-300">—</span>
                                        )}
                                    </td>

                                    {/* CALL NOTES (today's call only) */}
                                    <td className="px-3 py-3.5 align-middle text-center">
                                        {todayCall && todayCall.notes ? (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    setNotesCustomer({
                                                        ...customer,
                                                        lastCallOutcome: todayCall.outcome,
                                                        lastCallNotes: todayCall.notes
                                                    })
                                                }
                                                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-blue-200 bg-blue-50 text-blue-700 text-xs font-semibold whitespace-nowrap hover:bg-blue-100 transition-colors"
                                            >
                                                <FileText size={13} />
                                                View notes
                                            </button>
                                        ) : (
                                            <span className="block text-center text-slate-300">—</span>
                                        )}
                                    </td>

                                    {/* HISTORY (calls before today) */}
                                    <td className="px-3 py-3.5 align-middle text-center">
                                        {previousCalls.length > 0 ? (
                                            <button
                                                type="button"
                                                onClick={() => setHistoryCustomer(customer)}
                                                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold whitespace-nowrap hover:bg-slate-50 transition-colors"
                                            >
                                                <History size={13} />
                                                History
                                                <span className="ml-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-slate-100 text-slate-600 text-[10px] font-bold inline-flex items-center justify-center">
                                                    {previousCalls.length}
                                                </span>
                                            </button>
                                        ) : (
                                            <span className="block text-center text-slate-300">—</span>
                                        )}
                                    </td>

                                    {/* ACTIONS */}
                                    {showCallActions && (
                                        <td className="px-3 py-3.5 align-middle">
                                            <div className="flex flex-nowrap items-center gap-2">
                                               <button
    type="button"
    onClick={() => setSelectedCustomer(customer)}
    disabled={underReview}
    title={underReview ? "Waiting for Manager review" : "Call customer"}
    aria-label="Call customer"
    className={`w-9 h-9 shrink-0 rounded-lg inline-flex items-center justify-center ${
        underReview
            ? "bg-slate-200 text-slate-400 cursor-not-allowed"
            : "brand-gradient text-white shadow-sm hover:opacity-90"
    }`}
>
    <Phone size={16} />
</button>

{underReview && (
    <span className="text-[11px] font-semibold text-amber-600">
        In review
    </span>
)}

                                                {customer.lastCallOutcome === "No Answer" && (
                                                    <>
                                                        {customer.email && (
                                                            <button
                                                                type="button"
                                                                onClick={() => openEmail(customer)}
                                                                title="Send email"
                                                                aria-label="Send email"
                                                                className="bg-sky-100 text-sky-700 hover:bg-sky-200 w-9 h-9 shrink-0 rounded-lg inline-flex items-center justify-center"
                                                            >
                                                                <Mail size={15} />
                                                            </button>
                                                        )}

                                                        {customer.phone && (
                                                            <a
                                                                href={`sms:${customer.phone}`}
                                                                title="Send SMS"
                                                                aria-label="Send SMS"
                                                                className="bg-green-100 text-green-700 hover:bg-green-200 w-9 h-9 shrink-0 rounded-lg inline-flex items-center justify-center"
                                                            >
                                                                <MessageSquare size={15} />
                                                            </a>
                                                        )}
                                                    </>
                                                )}
                                            </div>
                                        </td>
                                    )}
                                </tr>
                            );
                        })}
                </tbody>
            </table>
            </div>
{selectedCustomer && (
    <CallModal
        key={selectedCustomer.id}
        customer={selectedCustomer}
        user={user}
        attendCallback={attendCallback}
        onAttendDone={onAttendDone}
        onRefresh={onRefresh}
        onClose={() => setSelectedCustomer(null)}
    />
)}

{notesCustomer && (
    <div
        className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
        onClick={() => setNotesCustomer(null)}
    >
        <div
            className="bg-white rounded-2xl w-full max-w-lg max-h-[85vh] flex flex-col shadow-xl"
            onClick={e => e.stopPropagation()}
        >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-5">
                <div>
                    <h3 className="text-xl font-bold text-slate-900">
                        Call Notes
                    </h3>
                    <p className="mt-1 text-sm text-slate-500">
                        {notesCustomer.name}
                        {" · "}
                        {notesCustomer.lastCallOutcome}
                    </p>
                </div>

                <button
                    type="button"
                    onClick={() => setNotesCustomer(null)}
                    className="text-slate-400 hover:text-slate-600 text-xl leading-none"
                    aria-label="Close"
                >
                    ✕
                </button>
            </div>

            <div className="p-5 overflow-y-auto">
                <FormattedCallNotes notes={notesCustomer.lastCallNotes} />
            </div>
        </div>
    </div>
)}
{historyCustomer && (
    <div
        className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
        onClick={() => setHistoryCustomer(null)}
    >
        <div
            className="bg-white rounded-2xl w-full max-w-xl max-h-[85vh] flex flex-col shadow-xl"
            onClick={e => e.stopPropagation()}
        >
            <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-5">
                <div>
                    <h3 className="text-xl font-bold text-slate-900">
                        Call History
                    </h3>
                    <p className="mt-1 text-sm text-slate-500">
                        {historyCustomer.name}
                        {" · "}
                        {previousCallsOf(callLogs, historyCustomer.id).length} previous call(s)
                    </p>
                </div>

                <button
                    type="button"
                    onClick={() => setHistoryCustomer(null)}
                    className="text-slate-400 hover:text-slate-600 text-xl leading-none"
                    aria-label="Close"
                >
                    ✕
                </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3">
                {previousCallsOf(callLogs, historyCustomer.id).map(call => (
                    <div
                        key={call.id}
                        className="rounded-xl border border-slate-200 p-4"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <span
                                className={`px-2.5 py-1 rounded-full text-xs font-medium ${outcomeBadge(call.outcome)}`}
                            >
                                {call.outcome}
                            </span>

                            <span className="text-xs text-slate-400">
                                {new Date(call.date).toLocaleString(undefined, {
                                    day: "numeric",
                                    month: "short",
                                    year: "numeric",
                                    hour: "numeric",
                                    minute: "2-digit"
                                })}
                            </span>
                        </div>

                        <div className="mt-3 text-sm">
                            {call.notes ? (
                                <FormattedCallNotes notes={call.notes} />
                            ) : (
                                <p className="text-slate-400">
                                    No notes recorded for this call.
                                </p>
                            )}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    </div>
)}
{emailCustomer && (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">

        <div className="bg-white rounded-2xl p-6 w-full max-w-lg">

            <h2 className="text-2xl font-bold text-slate-900 mb-1">
                {emailEditing ? "Edit Email" : "Send Email"}
            </h2>

            <p className="text-sm text-slate-500 mb-5">
                To: {emailCustomer.name} ({emailCustomer.email})
            </p>

            <p className="text-xs font-semibold text-slate-500 mb-1">
                SUBJECT
            </p>

            {emailEditing ? (
                <input
                    type="text"
                    value={emailDraft.subject}
                    onChange={e =>
                        setEmailDraft({ ...emailDraft, subject: e.target.value })
                    }
                    className="w-full border border-slate-300 rounded-lg p-3 text-sm font-medium text-slate-900 mb-4 outline-none focus:ring-2 focus:ring-blue-500"
                />
            ) : (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-sm font-medium text-slate-900 mb-4">
                    {emailDraft.subject}
                </div>
            )}

            <p className="text-xs font-semibold text-slate-500 mb-1">
                MESSAGE
            </p>

            {emailEditing ? (
                <textarea
                    rows={10}
                    value={emailDraft.message}
                    onChange={e =>
                        setEmailDraft({ ...emailDraft, message: e.target.value })
                    }
                    className="w-full border border-slate-300 rounded-lg p-4 text-sm text-slate-800 mb-2 outline-none focus:ring-2 focus:ring-blue-500"
                />
            ) : (
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 text-sm text-slate-800 whitespace-pre-line mb-6">
                    {emailDraft.message}
                </div>
            )}

            {emailEditing && (
                <button
                    onClick={resetEmail}
                    className="text-xs text-blue-600 mb-6"
                >
                    Reset to standard template
                </button>
            )}

            <div className="grid grid-cols-3 gap-3">
                <button
                    onClick={sendEmail}
                    disabled={!emailDraft.subject.trim() || !emailDraft.message.trim()}
                    className="brand-gradient text-white p-3 rounded-lg font-medium disabled:opacity-50"
                >
                    Send Email
                </button>

                <button
                    onClick={() => setEmailEditing(!emailEditing)}
                    className="bg-sky-100 text-sky-700 p-3 rounded-lg font-medium"
                >
                    {emailEditing ? "Done" : "Edit"}
                </button>

                <button
                    onClick={closeEmail}
                    className="border border-slate-300 text-slate-600 p-3 rounded-lg font-medium"
                >
                    Cancel
                </button>
            </div>

        </div>
    </div>
)}

            {customers.length === 0 && (
                <p className="text-center text-slate-500 py-8">
                    No customers available.
                </p>
            )}
        </div>
    );
}

// ======================================
// GENERIC MODULE PLACEHOLDER
// ======================================

function GenericPanel({ title, role }) {
    return (
        <div className="bg-white rounded-2xl p-8 card-shadow">
            <h2 className="text-2xl font-bold text-slate-900">
                {title}
            </h2>

            <p className="text-slate-500 mt-3">
                {title} module for {role}.
                Detailed functionality will be added in the next development stages.
            </p>
        </div>
    );
}

// ======================================
// CUSTOMER ALLOCATION
// ======================================



function AllocationPanel({ customers, limits, onRefresh }) {
    const [selectedRep, setSelectedRep] = useState("S001");
    const [popup, setPopup] = useState("");

    // Bottom-right message shown when the manager goes over the daily limit
    const [limitToast, setLimitToast] = useState("");

    useEffect(() => {
        if (!limitToast) return undefined;
        const timer = setTimeout(() => setLimitToast(""), 9000);
        return () => clearTimeout(timer);
    }, [limitToast]);

    // Edit (change representative) dialog
    const [editing, setEditing] = useState(null);      // the customer being edited
    const [editTarget, setEditTarget] = useState("");  // new representative id
    const [editReason, setEditReason] = useState("");
    const [editLock, setEditLock] = useState(true);
    const [editBusy, setEditBusy] = useState(false);
    const [editError, setEditError] = useState("");

    const salesReps = [
        { id: "S001", name: "Sales Representative 1" },
        { id: "S002", name: "Sales Representative 2" }
    ];

    // Customers already allocated to the selected representative
   // Display only: highest propensity first
const byPropensityDesc = (a, b) =>
    (Number(b.propensity) || 0) - (Number(a.propensity) || 0);

const todayPlan = buildCallList(
    customers,
    selectedRep,
    limitFor(limits, selectedRep)
);
const allocatedCustomers = todayPlan.list;

useEffect(() => {
    const reload = async () => {
        try {
            await flushSync();
            await refreshFromDatabase();
            if (onRefresh) onRefresh();
        } catch (e) {
            console.error(e);
        }
    };

    reload();
    const timer = setInterval(reload, 30000);
    return () => clearInterval(timer);
}, []);

const unallocatedCustomers = customers
    .filter(customer => !customer.assignedTo)
    .sort(byPropensityDesc);

    function isOnApprovedLeave(salesId) {
    const requests = getData("crm_requests");

    // Use today's local date, not UTC date
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    return requests.some(request => {
        if (
            request.type !== "Leave" ||
            request.status !== "Approved" ||
            String(request.salesId) !== String(salesId)
        ) {
            return false;
        }

        if (!request.from || !request.to) {
            return false;
        }

        const leaveFrom = new Date(request.from + "T00:00:00");
        const leaveTo = new Date(request.to + "T23:59:59");

        return today >= leaveFrom && today <= leaveTo;
    });
}

    function openEdit(customer) {
        const other = salesReps.find(rep => rep.id !== customer.assignedTo);

        setEditing(customer);
        setEditTarget(other ? other.id : "");
        setEditReason("");
        setEditLock(true);
        setEditError("");
    }

    function closeEdit() {
        if (editBusy) return;
        setEditing(null);
        setEditError("");
    }

    async function saveEdit() {
        if (!editing || !editTarget) return;

        if (!editReason.trim()) {
            setEditError("Please enter a reason for changing the representative.");
            return;
        }

        // Daily limit: the new rep may not go over 30 customers per day.
        const limit = limitFor(limits, editTarget);
        const load = activeLoad(customers, editTarget);

        if (!isFinishedCustomer(editing) && load + 1 > limit) {
            showLimitReached(editTarget, load, limit);
            return;
        }

        setEditBusy(true);
        setEditError("");

        try {
            // Make sure any pending browser -> database save has finished first.
            await flushSync();

            await API.post("/allocation-manager/transfer", {
                customerIds: [String(editing.id)],
                toRepId: editTarget,
                reason: editReason.trim(),
                lock: editLock
            });

            // Reload customers from the database so every screen shows the new owner.
            await refreshFromDatabase();
            if (onRefresh) onRefresh();

            const fromName =
                salesReps.find(r => r.id === editing.assignedTo)?.name || editing.assignedTo;
            const toName =
                salesReps.find(r => r.id === editTarget)?.name || editTarget;

            setPopup(`${editing.name} moved from ${fromName} to ${toName}.`);
            setEditing(null);
        } catch (e) {
            const data = e?.response?.data;

            if (data?.code === "DAILY_LIMIT_REACHED") {
                setLimitToast(data.message);
            } else {
                setEditError(
                    data?.message ||
                    e?.message ||
                    "Could not change the representative."
                );
            }
        } finally {
            setEditBusy(false);
        }
    }

    // Show the "daily limit" message in the bottom-right corner
    function showLimitReached(repId, current, limit) {
        const repName = salesReps.find(r => r.id === repId)?.name || repId;
        setLimitToast(limitMessage(repName, current, limit));
    }

    async function allocateCustomer(customer) {
        // Prevent duplicate allocation
        if (customer.assignedTo) {
            setPopup(
                `${customer.name} is already allocated to ${
                    salesReps.find(r => r.id === customer.assignedTo)?.name ||
                    customer.assignedTo
                }.`
            );
            return;
        }

        let targetRep = selectedRep;

        // Check whether selected representative is on approved leave
        if (isOnApprovedLeave(selectedRep)) {
            const otherRep = salesReps.find(
                rep => rep.id !== selectedRep
            );

            if (!otherRep || isOnApprovedLeave(otherRep.id)) {
                setPopup("Both sales representatives are on approved leave. No allocation was made.");
                return;
            }

            targetRep = otherRep.id;
        }

        // Daily limit: a rep can be given only 30 customers per day.
        const limit = limitFor(limits, targetRep);
        const load = activeLoad(customers, targetRep);

        if (!isFinishedCustomer(customer) && load + 1 > limit) {
            showLimitReached(targetRep, load, limit);
            return;
        }

        try {
            // Make sure any pending browser -> database save has finished first.
            await flushSync();

            // The server owns "who is assigned to whom", so the change is saved there
            // (it also checks the daily limit again and writes the allocation history).
            await API.post("/allocation-manager/transfer", {
                customerIds: [String(customer.id)],
                toRepId: targetRep,
                reason: "Allocated by manager",
                lock: true
            });

            await refreshFromDatabase();
            if (onRefresh) onRefresh();

            const assignedRep = salesReps.find(
                rep => rep.id === targetRep
            );

            setPopup(
                `${customer.name} successfully allocated to ${assignedRep?.name || targetRep}.`
            );
        } catch (e) {
            const data = e?.response?.data;

            if (data?.code === "DAILY_LIMIT_REACHED") {
                setLimitToast(data.message);
            } else {
                setPopup(data?.message || e?.message || "Could not allocate the customer.");
            }
        }
    }

    return (
        <div className="space-y-6">

            <div className="bg-white rounded-2xl p-6 card-shadow">
                <h2 className="text-2xl font-bold text-slate-900 mb-4">
                    Customer Allocation
                </h2>

                <label className="block font-medium mb-2">
                    Select Sales Representative
                </label>

                <select
                    value={selectedRep}
                    onChange={e => setSelectedRep(e.target.value)}
                    className="border rounded-lg p-3 w-full sm:w-80"
                >
                    {salesReps.map(rep => (
                        <option key={rep.id} value={rep.id}>
                            {rep.name}
                        </option>
                    ))}
                </select>

                <p className="text-sm text-slate-500 mt-2">
                    The customer lists below update when you change the representative.
                </p>

               <p className="text-sm text-slate-600 mt-3">
    Customers to call today: <b>{todayPlan.remaining}</b>
    {" · "}{todayPlan.called} of {todayPlan.total} called
    {" · "}daily limit {limitFor(limits, selectedRep)}
</p>
            </div>

            {/* ALREADY ALLOCATED CUSTOMERS */}
            <div className="bg-white rounded-2xl p-6 card-shadow">
                <div className="flex justify-between items-center mb-4">
                    <h3 className="text-lg font-bold text-slate-900">
                        Today's Customers.
                    </h3>

                    <span className="bg-green-100 text-green-700 px-3 py-1 rounded-full text-sm">
                        {allocatedCustomers.length}
                    </span>
                </div>

                {allocatedCustomers.length === 0 ? (
                    <p className="text-slate-500 py-4">
                        No customers allocated to this representative yet.
                    </p>
                ) : (
                    <div className="space-y-3">
                        {allocatedCustomers.map(customer => (
                            <div
                                key={customer.id}
                                className="border rounded-xl p-4 flex flex-wrap justify-between gap-3"
                            >
                                <div>
                                    <p className="font-semibold">
                                        {customer.name}
                                    </p>
                                    
                                    <p className="text-sm text-slate-500">
                                        Propensity: {customer.propensity || 0}%
                                    </p>
                                </div>

                                <div className="flex items-center gap-2 h-fit">
                                    <span className="bg-green-100 text-green-700 px-3 py-2 rounded-lg text-sm">
                                        Allocated
                                    </span>

                                    <button
                                        onClick={() => openEdit(customer)}
                                        className="border border-slate-300 text-slate-700 hover:bg-slate-50 px-3 py-2 rounded-lg text-sm"
                                    >
                                        Edit
                                    </button>
                                </div>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* UNALLOCATED CUSTOMERS */}
            <div className="bg-white rounded-2xl p-6 card-shadow">
                <div className="flex justify-between items-center mb-4">
                    <h3 className="text-lg font-bold text-slate-900">
                        Unallocated Customers
                    </h3>

                    <span className="bg-yellow-100 text-yellow-700 px-3 py-1 rounded-full text-sm">
                        {unallocatedCustomers.length}
                    </span>
                </div>

                {unallocatedCustomers.length === 0 ? (
                    <p className="text-slate-500 py-4">
                        All customers have been allocated.
                    </p>
                ) : (
                    <div className="space-y-3">
                        {unallocatedCustomers.map(customer => (
                            <div
                                key={customer.id}
                                className="border rounded-xl p-4 flex flex-wrap justify-between items-center gap-3"
                            >
                                <div>
                                    <p className="font-semibold">
                                        {customer.name}
                                    </p>
                                    <p className="text-sm text-slate-500">
                                        Propensity: {customer.propensity || 0}%
                                    </p>
                                </div>

                                <button
                                    onClick={() => allocateCustomer(customer)}
                                    className="brand-gradient text-white px-4 py-2 rounded-lg"
                                >
                                    Allocate
                                </button>
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {/* EDIT: CHANGE REPRESENTATIVE */}
            {editing && (
                <div
                    className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4"
                    onClick={closeEdit}
                >
                    <div
                        className="bg-white rounded-2xl p-6 max-w-md w-full shadow-xl"
                        onClick={e => e.stopPropagation()}
                    >
                        <h3 className="text-lg font-bold text-slate-900 mb-1">
                            Change Sales Representative
                        </h3>

                        <p className="text-sm text-slate-500 mb-4">
                            {editing.name} · currently with{" "}
                            <span className="font-medium text-slate-700">
                                {salesReps.find(r => r.id === editing.assignedTo)?.name ||
                                    editing.assignedTo}
                            </span>
                        </p>

                        <label className="block text-sm font-medium mb-1">
                            Move to
                        </label>

                        <select
                            value={editTarget}
                            onChange={e => setEditTarget(e.target.value)}
                            className="border rounded-lg p-3 w-full mb-4"
                        >
                            {salesReps
                                .filter(rep => rep.id !== editing.assignedTo)
                                .map(rep => {
                                    const onLeave = isOnApprovedLeave(rep.id);

                                    return (
                                        <option
                                            key={rep.id}
                                            value={rep.id}
                                            disabled={onLeave}
                                        >
                                            {rep.name}{onLeave ? " (on leave)" : ""}
                                        </option>
                                    );
                                })}
                        </select>

                        <label className="block text-sm font-medium mb-1">
                            Reason (required)
                        </label>

                        <textarea
                            value={editReason}
                            onChange={e => setEditReason(e.target.value)}
                            rows={3}
                            placeholder="Why is this customer being moved?"
                            className="border rounded-lg p-3 w-full mb-3"
                        />

                        <label className="flex items-start gap-2 text-sm text-slate-600 mb-4">
                            <input
                                type="checkbox"
                                checked={editLock}
                                onChange={e => setEditLock(e.target.checked)}
                                className="mt-1"
                            />
                            <span>
                                Lock this customer to the new representative so the
                                automatic allocation does not move them back.
                            </span>
                        </label>

                        {editError && (
                            <p className="text-sm text-red-600 bg-red-50 rounded-lg p-3 mb-4">
                                {editError}
                            </p>
                        )}

                        <div className="flex gap-3">
                            <button
                                onClick={closeEdit}
                                disabled={editBusy}
                                className="border px-5 py-2 rounded-lg flex-1 disabled:opacity-50"
                            >
                                Cancel
                            </button>

                            <button
                                onClick={saveEdit}
                                disabled={editBusy || !editTarget}
                                className="brand-gradient text-white px-5 py-2 rounded-lg flex-1 disabled:opacity-50"
                            >
                                {editBusy ? "Saving..." : "Save"}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* DAILY LIMIT MESSAGE (bottom right) */}
            {limitToast && (
                <div className="fixed bottom-4 right-4 z-[70] w-[calc(100vw-2rem)] max-w-sm">
                    <div className="bg-white rounded-2xl w-full overflow-hidden cb-pop border border-slate-200 shadow-2xl">
                        <div className="px-6 py-4 bg-red-600 text-white flex items-center justify-between gap-3">
                            <div className="flex items-center gap-3">
                                <Bell size={24} />
                                <h3 className="text-lg font-bold text-white">
                                    Daily Limit Reached
                                </h3>
                            </div>

                            <button
                                type="button"
                                onClick={() => setLimitToast("")}
                                title="Dismiss"
                                className="text-white/80 hover:text-white text-2xl leading-none"
                            >
                                ×
                            </button>
                        </div>

                        <div className="p-6 space-y-4">
                            <p className="text-slate-700">{limitToast}</p>

                            <button
                                type="button"
                                onClick={() => setLimitToast("")}
                                className="w-full brand-gradient text-white px-4 py-3 rounded-xl font-medium"
                            >
                                OK
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* POPUP */}
            {popup && (
                <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
                    <div className="bg-white rounded-2xl p-6 max-w-sm w-full shadow-xl">
                        <h3 className="text-lg font-bold text-slate-900 mb-3">
                            Allocation Update
                        </h3>

                        <p className="text-slate-600 mb-5">
                            {popup}
                        </p>

                        <button
                            onClick={() => setPopup("")}
                            className="brand-gradient text-white px-5 py-2 rounded-lg w-full"
                        >
                            OK
                        </button>
                    </div>
                </div>
            )}

        </div>
    );
}
const EXPECTED_COLS = [
  "customer_id","name","email","phone","city","age","employment_type",
  "monthly_income","credit_score","existing_products","product_interest",
  "requested_amount","website_visits","website_time_seconds",
  "days_since_last_contact","interest","preferred_time","lead_status",
  "propensity_score_demo","propensity_tier_demo"
];
const REQUIRED_COLS = ["name", "phone"];   // add more here if you want them mandatory
const COLUMN_TYPES = {
  age: "age", credit_score: "credit", website_visits: "int",
  website_time_seconds: "int", days_since_last_contact: "int",
  monthly_income: "money", requested_amount: "money",
  propensity_score_demo: "percent"
};

function coerce(type, raw) {
  const s = String(raw ?? "").trim();
  if (s === "") return { value: "", state: "empty" };
  let t = s.replace(/[₹,\s]/g, "").replace(/^(rs\.?|inr)/i, "");
  if (type === "percent") t = t.replace(/%$/, "");
  const n = Number(t);
  if (t === "" || !Number.isFinite(n) || n < 0) return { value: "", state: "invalid" };
  if (type === "percent" && n > 100) return { value: "", state: "invalid" };
  if (type === "age" && n > 120) return { value: "", state: "invalid" };
  if (type === "credit" && n > 900) return { value: "", state: "invalid" };
  const isInt = type === "int" || type === "age" || type === "credit";
  if (isInt && !Number.isInteger(n)) return { value: Math.round(n), state: "fixed" };
  return { value: n, state: String(n) === s ? "ok" : "fixed" };
}

// notes: "rowIndex|column" -> { kind: "fixed" | "removed" | "edited", from, to }
function cleanRows(rows) {
  const notes = {};
  const out = rows.map((row, i) => {
    const r = { ...row };
    Object.entries(COLUMN_TYPES).forEach(([col, type]) => {
      if (r[col] === undefined) return;
      const res = coerce(type, r[col]);
      if (res.state === "fixed") notes[`${i}|${col}`] = { kind: "fixed", from: String(r[col]), to: res.value };
      if (res.state === "invalid") notes[`${i}|${col}`] = { kind: "removed", from: String(r[col]) };
      if (res.state !== "ok") r[col] = res.value;
    });
    return r;
  });
  return { rows: out, notes };
}

const makeUploadId = () => {
  const d = new Date(), p = n => String(n).padStart(2, "0");
  return `UPL-${d.getFullYear()}${p(d.getMonth()+1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${Math.random().toString(36).slice(2,6).toUpperCase()}`;
};   // e.g. UPL-20261214-101530-4F7A

function PreviewTable({ rows, cols }) {
  return (
    <div className="overflow-x-auto border rounded-xl">
      <table className="text-xs w-full">
        <thead className="bg-slate-50"><tr>{cols.map(c => <th key={c} className="px-2 py-1 text-left whitespace-nowrap">{c}</th>)}</tr></thead>
        <tbody>{rows.map((r, i) => <tr key={i} className="border-t">{cols.map(c => <td key={c} className="px-2 py-1 whitespace-nowrap">{String(r[c] ?? "")}</td>)}</tr>)}</tbody>
      </table>
    </div>
  );
}
function StatCard({ label, value, tone }) {
  return (
    <div className={`rounded-xl p-3 text-center ${tone}`}>
      <div className="text-2xl font-bold">{value}</div>
      <div className="text-xs">{label}</div>
    </div>
  );
}

// ======================================
// CUSTOMER DATA UPLOAD (CSV / EXCEL / JSON / TSV / TXT)
// ======================================
function UploadPanel({ onRefresh, user }) {
    const [message, setMessage] = useState("");
    const [session, setSession] = useState(null);
    const [tab, setTab] = useState("summary");
const [page, setPage] = useState(0);
const [dupChoice, setDupChoice] = useState({});   // rowNo -> "update" | "skip"
const [saving, setSaving] = useState(false);
const [done, setDone] = useState(null);           // success card after upload
const PAGE_SIZE = 15;
    const clean = v => String(v ?? "").trim();
    const normPhone = v => String(v ?? "").replace(/\D/g, "");

    const pending = useMemo(
        () => (session && session.status === "review" ? analyse(session.rows) : null),
        [session]
    );

    // Different files name the same column differently - map them to ours.
    const ALIASES = {
        customer_id: ["customerid", "customer_no", "customer_number", "cust_id", "client_id", "id"],
        name: ["customer_name", "full_name", "fullname", "client_name", "lead_name"],
        email: ["email_address", "e_mail", "mail", "email_id"],
        phone: ["phone_number", "mobile", "mobile_number", "mobile_no", "contact", "contact_number", "phone_no", "cell", "telephone"],
        propensity_score_demo: ["propensity", "propensity_score", "score"],
        propensity_tier_demo: ["propensity_tier", "tier"],
        preferred_time: ["preferred_call_time", "best_time", "call_time"],
        lead_status: ["status"]
    };

    function normalizeKey(k) {
        return String(k ?? "")
            .replace(/^\uFEFF/, "")
            .trim()
            .replace(/([a-z0-9])([A-Z])/g, "$1_$2") 
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "_")
            .replace(/^_+|_+$/g, "");
    }
    function canonicalOf(h) {
    const n = normalizeKey(h);
    if (EXPECTED_COLS.includes(n)) return n;
    return Object.keys(ALIASES).find(c => ALIASES[c].includes(n)) || null;
}

function headerReport(rows) {
    const original = [...new Set(rows.flatMap(r => Object.keys(r || {})))];
    const fixes = [], unknown = [], present = new Set();
    original.forEach(h => {
        const canon = canonicalOf(h);
        if (!canon) unknown.push(h);
        else { present.add(canon); if (canon !== h) fixes.push({ from: h, to: canon }); }
    });
    return {
        fixes, unknown, matched: present.size,
        missingRequired: REQUIRED_COLS.filter(c => !present.has(c))
    };
}

    function normalizeRow(raw) {
        const row = {};
        Object.keys(raw || {}).forEach(k => {
            const key = normalizeKey(k);
            if (key) row[key] = raw[k];
        });
        Object.entries(ALIASES).forEach(([canonical, list]) => {
            if (row[canonical] !== undefined && clean(row[canonical]) !== "") return;
            for (const alt of list) {
                if (row[alt] !== undefined && clean(row[alt]) !== "") {
                    row[canonical] = row[alt];
                    break;
                }
            }
        });
        return row;
    }

    // Reads ANY supported file into an array of row objects.
    async function readRows(file) {
        const ext = (file.name.split(".").pop() || "").toLowerCase();

        // Excel / OpenOffice spreadsheets
        if (["xlsx", "xls", "xlsm", "xlsb", "ods"].includes(ext)) {
            const XLSX = await import("xlsx");
            const buffer = await file.arrayBuffer();
            const wb = XLSX.read(buffer, { type: "array" });
            const sheet = wb.Sheets[wb.SheetNames[0]];
            return XLSX.utils.sheet_to_json(sheet, { defval: "", raw: false });
        }
        if (["db", "sqlite", "sqlite3"].includes(ext)) {
    const initSqlJs = (await import("sql.js")).default;
    const wasmUrl = (await import("sql.js/dist/sql-wasm.wasm?url")).default;
    const SQL = await initSqlJs({ locateFile: () => wasmUrl });
    const db = new SQL.Database(new Uint8Array(await file.arrayBuffer()));
    const tables = db.exec("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'");
    if (!tables.length) throw new Error("No tables found in this database file.");
    const names = tables[0].values.map(v => v[0]);
    const table = names.find(n => /customer|lead/i.test(n)) || names[0];
    const res = db.exec(`SELECT * FROM "${table}"`);
    if (!res.length) return [];
    const { columns, values } = res[0];
    return values.map(v => Object.fromEntries(columns.map((c, i) => [c, v[i]])));
}
        const text = await file.text();

        if (text.includes("\u0000")) {
            throw new Error("This file type is not supported (it looks like a binary file). Use CSV, TSV, TXT, JSON, XLSX, XLS or ODS.");
        }

        // JSON
        if (ext === "json" || /^\s*[\[{]/.test(text)) {
            try {
                let data = JSON.parse(text);
                if (!Array.isArray(data)) {
                    data =
                        data.data || data.customers || data.leads ||
                        data.records || data.rows || Object.values(data);
                }
                if (Array.isArray(data)) return data;
            } catch (e) {
                if (ext === "json") throw new Error("The JSON file is not valid JSON.");
            }
        }

        // CSV, TSV, TXT, semicolon / pipe separated or anything text-based
        const Papa = (await import("papaparse")).default;
        const parsed = Papa.parse(text.replace(/^\uFEFF/, ""), {
            header: true,
            skipEmptyLines: true,
            delimitersToGuess: [",", "\t", ";", "|"]
        });
        return parsed.data;
    }

    function buildCustomer(row, index) {
        const customerId = clean(row.customer_id);
        return {
            ...row,
            id: customerId || `IMP${Date.now()}${index}`,
            customer_id: customerId,
            name: clean(row.name),
            email: clean(row.email).toLowerCase(),
            phone: clean(row.phone),
            propensity: row.propensity_score_demo ?? "",
            propensityTier: row.propensity_tier_demo ?? "",
            preferredTime: row.preferred_time ?? "",
            status: row.lead_status ?? "",
            assignedTo: null,
            callbacks: 0
        };
    }

    function analyse(rows) {
        const existing = getData("crm_customers");

        const byId = new Map();
        const byEmail = new Map();
        const byPhone = new Map();
        existing.forEach(e => {
            const id = clean(e.customer_id).toLowerCase();
            const em = clean(e.email).toLowerCase();
            const ph = normPhone(e.phone);
            if (id) byId.set(id, e);
            if (em) byEmail.set(em, e);
            if (ph) byPhone.set(ph, e);
        });

        const seen = new Set();
        const accepted = [];
        const duplicates = [];
        const errors = [];

        rows.forEach((row, index) => {
            const rowNo = index + 2; // header row + 1-based
            const c = buildCustomer(row, index);
            const digits = normPhone(c.phone);
            const label = c.name || c.customer_id || "(no name)";

            if (!c.name) {
                errors.push({ rowNo, label, reason: "Name is missing" });
                return;
            }
            if (!digits) {
                errors.push({ rowNo, label, reason: "Phone number is missing" });
                return;
            }
            if (digits.length < 7 || digits.length > 15) {
                errors.push({ rowNo, label, reason: "Phone number is not valid" });
                return;
            }
            if (c.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.email)) {
                errors.push({ rowNo, label, reason: "Email address is not valid" });
                return;
            }
            if (clean(c.propensity) !== "") {
                const score = Number(String(c.propensity).replace("%", ""));
                if (Number.isNaN(score) || score < 0 || score > 100) {
                    errors.push({ rowNo, label, reason: "Propensity score must be a number from 0 to 100" });
                    return;
                }
                c.propensity = score;
            }

            const keys = [
                c.customer_id && "id:" + c.customer_id.toLowerCase(),
                c.email && "em:" + c.email,
                "ph:" + digits
            ].filter(Boolean);

            // Same customer repeated inside the uploaded file
            if (keys.some(k => seen.has(k))) {
                duplicates.push({
                    rowNo, label, customer: c, existing: null,
                    reason: "Repeated inside this file"
                });
                return;
            }
            keys.forEach(k => seen.add(k));

            // Already in the system
          // Already in the system
const idHit = c.customer_id && byId.get(c.customer_id.toLowerCase());
const emHit = c.email && byEmail.get(c.email);
const phHit = byPhone.get(digits);
const match = idHit || emHit || phHit;

if (match) {
    duplicates.push({
        rowNo, label, customer: c, existing: match,
        reason: "Already exists in the system",
        matchedOn: idHit ? "customer ID" : emHit ? "email" : "phone"
    });
    return;
}

            accepted.push(c);
        });

        return { accepted, duplicates, errors };
    }
    function commitCell(i, col, text) {
    setSession(s => {
        const rows = s.rows.slice();
        const notes = { ...s.notes };
        const key = `${i}|${col}`;
        const type = COLUMN_TYPES[col];
        const res = type ? coerce(type, text) : { value: clean(text), state: "ok" };
        if (res.state === "invalid") {
            rows[i] = { ...rows[i], [col]: "" };
            notes[key] = { kind: "removed", from: text };
        } else {
            rows[i] = { ...rows[i], [col]: res.value };
            if (notes[key]) notes[key] = { kind: "edited", from: notes[key].from, to: res.value };
        }
        return { ...s, rows, notes };
    });
}

    async function saveResult(result) {
    setSaving(true);
    let list = getData("crm_customers");
    let updated = 0;

    const uploadId = makeUploadId();
    const stamp = {
        uploadId,
        uploadedAt: new Date().toISOString(),
        uploadedBy: user?.id ?? null,
        sourceFile: session?.fileName ?? ""
    };

    const toUpdate = result.duplicates.filter(d => d.existing && dupChoice[d.rowNo] === "update");
    const skippedDuplicates = result.duplicates.length - toUpdate.length;

    toUpdate.forEach(d => {
        const i = list.findIndex(e => String(e.id) === String(d.existing.id));
        if (i >= 0) {
            const old = list[i];
            list[i] = {
                ...old,
                ...d.customer,
                id: old.id,
                assignedTo: old.assignedTo ?? null,
                callbacks: old.callbacks ?? 0,
                status: old.status || d.customer.status,
                lastCallOutcome: old.lastCallOutcome,
                uploadId: old.uploadId ?? uploadId,
                lastUploadId: uploadId
            };
            updated++;
        }
    });

    saveData("crm_customers", [...list, ...result.accepted.map(c => ({ ...c, ...stamp }))]);

    saveData("crm_upload_batches", [
        ...getData("crm_upload_batches"),
        {
            id: uploadId,
            fileName: session?.fileName ?? "",
            uploadedBy: user?.id ?? null,
            totalRows: session?.rows.length ?? 0,
            addedCount: result.accepted.length,
            updatedCount: updated,
            skippedCount: skippedDuplicates + result.errors.length,
            headerFixes: session?.headerFixes ?? [],
            valueChanges: Object.entries(session?.notes ?? {}).slice(0, 500).map(([cell, n]) => ({ cell, ...n }))
        }
    ]);

    try { await flushSync(); } catch (e) { console.error(e); }

    const parts = [];
    if (result.accepted.length) parts.push(`${result.accepted.length} new customers added`);
    if (updated) parts.push(`${updated} existing customers updated`);
    if (skippedDuplicates) parts.push(`${skippedDuplicates} rows already there (skipped)`);
    if (result.errors.length) parts.push(`${result.errors.length} rows with errors skipped`);

    setSaving(false);
    setSession(null);
    setMessage("");
    setDone({ uploadId, summary: parts.join(", ") || "nothing to save" });
    if (onRefresh) onRefresh();
}


   async function uploadFile(event) {
    const file = event.target.files[0];
    if (!file) return;
    setMessage("");
    setSession(null);
    setDone(null); setTab("summary"); setPage(0); setDupChoice({});
    try {
        const rawRows = await readRows(file);
        const objs = (Array.isArray(rawRows) ? rawRows : []).filter(r => r && typeof r === "object");

        if (objs.length === 0) {
            setSession({ fileName: file.name, status: "rejected", issues: ["The file is empty or has no readable rows."] });
            event.target.value = "";
            return;
        }

        const report = headerReport(objs);
        const issues = [];
        if (report.missingRequired.length)
            issues.push(`Required column(s) missing: ${report.missingRequired.join(", ")}.`);
        if (report.matched < 3)
            issues.push(`Only ${report.matched} column(s) match our format. Expected: ${EXPECTED_COLS.join(", ")}.`);

        if (issues.length) {      // outcome 3: cannot be fixed -> manager must correct the file
            setSession({
                fileName: file.name, status: "rejected", issues,
                foundCols: [...new Set(objs.flatMap(r => Object.keys(r)))]
            });
            event.target.value = "";
            return;
        }

        const { rows, notes } = cleanRows(objs.map(normalizeRow));
        setSession({
            fileName: file.name, status: "review",
            headerFixes: report.fixes, unknownCols: report.unknown,
            rawPreview: objs.slice(0, 10), rows, notes
        });
    } catch (error) {
        console.error("Upload error:", error);
        setMessage(error.message || "Unable to read this file.");
    }
    event.target.value = "";
}
    const notes = session?.notes || {};
const fixedCells = Object.entries(notes).filter(([, n]) => n.kind === "fixed");
const attentionCells = Object.entries(notes).filter(([, n]) => n.kind === "removed" || n.kind === "edited");
const removedCount = Object.values(notes).filter(n => n.kind === "removed").length;
const dataCols = session?.rows ? EXPECTED_COLS.filter(c => session.rows.some(r => r[c] !== undefined)) : [];
const totalPages = session?.rows ? Math.max(1, Math.ceil(session.rows.length / PAGE_SIZE)) : 1;
const updateCount = pending ? pending.duplicates.filter(d => d.existing && dupChoice[d.rowNo] === "update").length : 0;
const fixCount = attentionCells.length + (pending ? pending.errors.length : 0);
const tabs = pending ? [
    ["summary", "Summary"],
    ["fix", `Fix issues${fixCount ? ` (${fixCount})` : ""}`],
    ["dups", `Already there${pending.duplicates.length ? ` (${pending.duplicates.length})` : ""}`],
    ["data", "Edit data"],
    ["compare", "Original vs modified"]
] : [];

function downloadBlob(content, filename, type) {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    URL.revokeObjectURL(url);
}
const baseName = () => (session?.fileName || "upload").replace(/\.[^.]+$/, "");

async function downloadCorrectedCsv() {
    const Papa = (await import("papaparse")).default;
    const csv = Papa.unparse({ fields: dataCols, data: session.rows.map(r => dataCols.map(c => r[c] ?? "")) });
    downloadBlob("\uFEFF" + csv, `${baseName()}_corrected.csv`, "text/csv;charset=utf-8");
}

async function downloadCorrectedXlsx() {
    const XLSX = await import("xlsx");
    const ws = XLSX.utils.aoa_to_sheet([dataCols, ...session.rows.map(r => dataCols.map(c => r[c] ?? ""))]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Customers");
    XLSX.writeFile(wb, `${baseName()}_corrected.xlsx`);
}

async function downloadChangeReport() {
    const Papa = (await import("papaparse")).default;
    const data = [];
    session.headerFixes.forEach(h => data.push(["Column renamed", "", h.from, h.to]));
    Object.entries(session.notes).forEach(([k, n]) => {
        const [i, col] = k.split("|");
        const what = n.kind === "fixed" ? "Value corrected"
                   : n.kind === "removed" ? "Value removed (left blank)" : "Value edited by manager";
        data.push([what, Number(i) + 2, `${col}: ${n.from}`, n.kind === "removed" ? "" : n.to]);
    });
    pending?.errors.forEach(e => data.push(["Row error", e.rowNo, e.label, e.reason]));
    pending?.duplicates.forEach(d => data.push(["Already there", d.rowNo, d.label,
        d.existing ? `Already exists (same ${d.matchedOn})` : "Repeated inside this file"]));
    const csv = Papa.unparse({ fields: ["Type", "Row", "Original / detail", "New / reason"], data });
    downloadBlob("\uFEFF" + csv, `${baseName()}_change_report.csv`, "text/csv;charset=utf-8");
}

async function downloadTemplate() {
    const Papa = (await import("papaparse")).default;
    downloadBlob(Papa.unparse({ fields: EXPECTED_COLS, data: [] }), "customer_upload_template.csv", "text/csv;charset=utf-8");
}

    return (
    <div className="bg-white rounded-2xl p-7 card-shadow">
        <h2 className="text-2xl font-bold text-slate-900 mb-3">Upload Customer Data</h2>

        <p className="text-slate-500 mb-5">
            Upload customer data as CSV, Excel, JSON, TSV, TXT or a SQLite .db file.
            The file is checked and tidied first, and you review everything before it is saved.
            Customers already there are listed so you can choose to skip them or upload them again.
        </p>

        <input
            id="upload-file-input"
            type="file"
            accept=".csv,.tsv,.txt,.json,.xlsx,.xls,.xlsm,.xlsb,.ods,.db,.sqlite,.sqlite3"
            onChange={uploadFile}
            className="border p-4 rounded-xl w-full"
        />

        {message && <p className="mt-4 text-sm font-medium text-blue-700">{message}</p>}

        {done && (
            <div className="mt-4 rounded-xl bg-green-50 p-4 text-sm text-green-800">
                <p className="font-semibold">Upload complete</p>
                <p>{done.summary}.</p>
                <p className="mt-2">
                    Upload ID:{" "}
                    <code className="bg-white px-2 py-0.5 rounded border">{done.uploadId}</code>
                    <button onClick={() => navigator.clipboard?.writeText(done.uploadId)} className="ml-3 underline">Copy</button>
                </p>
            </div>
        )}

        {/* UPLOAD HISTORY */}
        <div className="mt-6">
            <h3 className="text-lg font-bold text-slate-900 mb-2">Upload History</h3>
            {getData("crm_upload_batches").length === 0 ? (
                <p className="text-sm text-slate-500">No uploads yet.</p>
            ) : (
                <div className="overflow-auto max-h-80 border rounded-xl">
                    <table className="w-full text-sm whitespace-nowrap">
                        <thead className="bg-slate-50 text-left sticky top-0">
                            <tr>
                                {["Upload ID", "Date & time", "File", "Rows", "Added", "Updated", "Skipped"].map(h => (
                                    <th key={h} className="px-3 py-2">{h}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {getData("crm_upload_batches").slice().reverse().map(b => {
                                // Date and time are read from the ID: UPL-YYYYMMDD-HHMMSS-XXXX
                                const t = String(b.id).match(/^UPL-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})/);
                                return (
                                    <tr key={b.id} className="border-t">
                                        <td className="px-3 py-2"><code>{b.id}</code></td>
                                        <td className="px-3 py-2">{t ? `${t[3]}-${t[2]}-${t[1]} ${t[4]}:${t[5]}` : "—"}</td>
                                        <td className="px-3 py-2">{b.fileName || "—"}</td>
                                        <td className="px-3 py-2">{b.totalRows}</td>
                                        <td className="px-3 py-2">{b.addedCount}</td>
                                        <td className="px-3 py-2">{b.updatedCount}</td>
                                        <td className="px-3 py-2">{b.skippedCount}</td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </div>

        {session && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">

            {/* HEADER */}
            <div className="px-6 py-4 border-b flex items-start justify-between">
              <div>
                <h3 className="text-xl font-bold text-slate-900">Review upload</h3>
                <p className="text-sm text-slate-500">{session.fileName}</p>
              </div>
              <button onClick={() => { setSession(null); setMessage("Upload cancelled."); }}
                      className="text-slate-400 hover:text-slate-700 text-2xl leading-none">×</button>
            </div>

            {/* BODY */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">

              {/* Outcome 3: cannot be fixed */}
              {session.status === "rejected" && (
                <div className="space-y-4">
                  <div className="bg-red-50 rounded-xl p-4">
                    <p className="font-semibold text-red-700 mb-2">
                      This file cannot be uploaded. Please correct it on your side and upload again.
                    </p>
                    <ul className="list-disc ml-5 text-sm text-red-700 space-y-1">
                      {session.issues.map((t, i) => <li key={i}>{t}</li>)}
                    </ul>
                  </div>
                  {session.foundCols && (
                    <div>
                      <p className="text-sm font-semibold mb-1">Columns found in your file</p>
                      <div className="flex flex-wrap gap-2">
                        {session.foundCols.map(c => (
                          <span key={c} className={`text-xs px-2 py-1 rounded-full ${canonicalOf(c) ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"}`}>{c}</span>
                        ))}
                      </div>
                      <p className="text-xs text-slate-500 mt-1">Green = recognised, red = not recognised.</p>
                    </div>
                  )}
                  <div>
                    <p className="text-sm font-semibold mb-1">Required columns</p>
                    <div className="flex flex-wrap gap-2">
                      {REQUIRED_COLS.map(c => <span key={c} className="text-xs px-2 py-1 rounded-full bg-slate-100">{c}</span>)}
                    </div>
                  </div>
                </div>
              )}

              {pending && (
                <>
                  {/* Banner */}
                  {(() => {
                    const nothing = !session.headerFixes.length && !fixedCells.length &&
                                    !attentionCells.length && !pending.errors.length;
                    const needs = removedCount || pending.errors.length;
                    const cls = nothing ? "bg-green-50 text-green-700" : needs ? "bg-yellow-50 text-yellow-700" : "bg-blue-50 text-blue-700";
                    const text = nothing ? "Everything is correct."
                      : needs ? "Some values could not be fixed automatically. Edit them in 'Fix issues' or upload them blank."
                      : "A few things were tidied automatically. Please review.";
                    return <p className={`rounded-xl p-3 font-semibold ${cls}`}>{text}</p>;
                  })()}

                  {/* Stat cards */}
                  <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
                    <StatCard label="Rows in file" value={session.rows.length} tone="bg-slate-50 text-slate-700" />
                    <StatCard label="Ready to add" value={pending.accepted.length} tone="bg-green-50 text-green-700" />
                    <StatCard label="Already there" value={pending.duplicates.length} tone="bg-orange-50 text-orange-700" />
                    <StatCard label="Row errors" value={pending.errors.length} tone="bg-red-50 text-red-700" />
                    <StatCard label="Auto-corrected" value={fixedCells.length + session.headerFixes.length} tone="bg-blue-50 text-blue-700" />
                    <StatCard label="Values removed" value={removedCount} tone="bg-yellow-50 text-yellow-700" />
                  </div>

                  {/* Tab bar */}
                  <div className="flex gap-1 border-b overflow-x-auto">
                    {tabs.map(([key, label]) => (
                      <button key={key} onClick={() => setTab(key)}
                        className={`px-4 py-2 text-sm font-medium whitespace-nowrap -mb-px border-b-2 ${tab === key ? "border-blue-600 text-blue-700" : "border-transparent text-slate-500 hover:text-slate-800"}`}>
                        {label}
                      </button>
                    ))}
                  </div>

                  {/* SUMMARY */}
                  {tab === "summary" && (
                    <div className="space-y-4 text-sm">
                      {session.headerFixes.length > 0 && (
                        <div>
                          <p className="font-semibold mb-2">Column names corrected ({session.headerFixes.length})</p>
                          <div className="flex flex-wrap gap-2">
                            {session.headerFixes.map((h, i) => (
                              <span key={i} className="bg-blue-50 text-blue-800 rounded-full px-3 py-1 text-xs">{h.from} → <b>{h.to}</b></span>
                            ))}
                          </div>
                        </div>
                      )}
                      {fixedCells.length > 0 && (
                        <div>
                          <p className="font-semibold mb-2">Values corrected ({fixedCells.length})</p>
                          <div className="max-h-48 overflow-y-auto border rounded-xl divide-y">
                            {fixedCells.slice(0, 100).map(([k, n]) => {
                              const [i, col] = k.split("|");
                              return (
                                <p key={k} className="px-3 py-1.5">
                                  Row {Number(i) + 2} · {col}: <span className="text-slate-500">"{n.from}"</span> → <b>{String(n.to)}</b>
                                </p>
                              );
                            })}
                          </div>
                        </div>
                      )}
                      {session.unknownCols?.length > 0 && (
                        <p className="text-slate-500">
                          Extra columns not in our standard format (saved as extra information): {session.unknownCols.join(", ")}
                        </p>
                      )}
                      {!session.headerFixes.length && !fixedCells.length && (
                        <p className="text-slate-500">No corrections were needed.</p>
                      )}
                    </div>
                  )}

                  {/* FIX ISSUES */}
                  {tab === "fix" && (
                    <div className="space-y-5">
                      {fixCount === 0 && <p className="text-sm text-slate-500">Nothing needs fixing.</p>}

                      {attentionCells.length > 0 && (
                        <div>
                          <p className="font-semibold text-yellow-700 mb-2">
                            Values that could not be read. Edit them, or leave blank to upload empty.
                          </p>
                          <div className="border rounded-xl overflow-hidden">
                            <table className="w-full text-sm">
                              <thead className="bg-slate-50 text-left">
                                <tr><th className="px-3 py-2">Row</th><th>Column</th><th>Original</th><th>Value to upload</th></tr>
                              </thead>
                              <tbody>
                                {attentionCells.slice(0, 100).map(([k, n]) => {
                                  const [i, col] = k.split("|");
                                  const cur = session.rows[i][col];
                                  return (
                                    <tr key={k} className="border-t">
                                      <td className="px-3 py-2">{Number(i) + 2}</td>
                                      <td>{col}</td>
                                      <td className="text-red-600">{n.from}</td>
                                      <td className="py-1">
                                        <input key={k + String(cur)} defaultValue={cur}
                                               onBlur={e => { if (e.target.value !== String(cur ?? "")) commitCell(Number(i), col, e.target.value); }}
                                               className="border rounded px-2 py-1 w-40" />
                                        {n.kind === "edited" && <span className="ml-2 text-xs text-green-700">edited</span>}
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      )}

                      {pending.errors.length > 0 && (
                        <div>
                          <p className="font-semibold text-red-700 mb-2">
                            Rows with errors ({pending.errors.length}). Fix them here, or they will be skipped.
                          </p>
                          <div className="space-y-2">
                            {pending.errors.slice(0, 100).map(e => {
                              const i = e.rowNo - 2;
                              return (
                                <div key={e.rowNo} className="text-sm bg-red-50 rounded-xl p-3">
                                  <p className="mb-2">Row {e.rowNo} — {e.reason}</p>
                                  <div className="flex flex-wrap gap-2">
                                    {["name", "phone", "email"].map(col => {
                                      const cur = session.rows[i][col] ?? "";
                                      return (
                                        <input key={col + String(cur)} defaultValue={cur} placeholder={col}
                                               onBlur={ev => { if (ev.target.value !== String(cur)) commitCell(i, col, ev.target.value); }}
                                               className="border rounded px-2 py-1 bg-white" />
                                      );
                                    })}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* DUPLICATES */}
                  {tab === "dups" && (
                    <div className="space-y-3">
                      {pending.duplicates.length === 0 ? (
                        <p className="text-sm text-slate-500">No customers are already there.</p>
                      ) : (
                        <>
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-sm text-slate-600">
                              These customers are already there or repeated in the file. Choose what to do with each one. The default is Skip.
                            </p>
                            <div className="flex gap-2">
                              <button onClick={() => setDupChoice(Object.fromEntries(pending.duplicates.filter(d => d.existing).map(d => [d.rowNo, "update"])))}
                                      className="border px-3 py-1 rounded-lg text-sm">Update all existing</button>
                              <button onClick={() => setDupChoice({})} className="border px-3 py-1 rounded-lg text-sm">Skip all</button>
                            </div>
                          </div>
                          <div className="overflow-x-auto border rounded-xl">
                            <table className="w-full text-sm">
                              <thead className="bg-slate-50 text-left">
                                <tr>
                                  <th className="px-3 py-2">Row</th><th>Customer in file</th><th>Phone</th>
                                  <th>Why it is already there</th><th>Already in system</th><th className="pr-3">Action</th>
                                </tr>
                              </thead>
                              <tbody>
                                {pending.duplicates.map(d => (
                                  <tr key={d.rowNo} className="border-t">
                                    <td className="px-3 py-2">{d.rowNo}</td>
                                    <td>{d.label}</td>
                                    <td>{d.customer.phone}</td>
                                    <td>{d.existing ? `Same ${d.matchedOn}` : "Repeated inside this file"}</td>
                                    <td>{d.existing ? `${d.existing.name} · ${d.existing.phone}` : "—"}</td>
                                    <td className="pr-3 py-1">
                                      {d.existing ? (
                                        <select value={dupChoice[d.rowNo] || "skip"}
                                                onChange={e => setDupChoice(s => ({ ...s, [d.rowNo]: e.target.value }))}
                                                className="border rounded-lg px-2 py-1">
                                          <option value="skip">Skip</option>
                                          <option value="update">Upload again (update)</option>
                                        </select>
                                      ) : <span className="text-slate-400">Skipped</span>}
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </>
                      )}
                    </div>
                  )}

                  {/* EDIT DATA (every cell editable, paged) */}
                  {tab === "data" && (
                    <div className="space-y-2">
                      <p className="text-sm text-slate-500">
                        Click any cell to edit. <span className="bg-blue-100 px-1 rounded">Blue</span> = auto-corrected,{" "}
                        <span className="bg-yellow-100 px-1 rounded">yellow</span> = removed,{" "}
                        <span className="bg-green-100 px-1 rounded">green</span> = edited by you.
                      </p>
                      <div className="overflow-x-auto border rounded-xl">
                        <table className="text-xs w-full">
                          <thead className="bg-slate-50">
                            <tr>
                              <th className="px-2 py-1 text-left">Row</th>
                              {dataCols.map(c => <th key={c} className="px-2 py-1 text-left whitespace-nowrap">{c}</th>)}
                            </tr>
                          </thead>
                          <tbody>
                            {session.rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((r, k) => {
                              const i = page * PAGE_SIZE + k;
                              return (
                                <tr key={i} className="border-t">
                                  <td className="px-2 py-1 text-slate-400">{i + 2}</td>
                                  {dataCols.map(c => {
                                    const n = notes[`${i}|${c}`];
                                    const tint = !n ? "" : n.kind === "removed" ? "bg-yellow-100" : n.kind === "edited" ? "bg-green-100" : "bg-blue-100";
                                    const cur = String(r[c] ?? "");
                                    return (
                                      <td key={c} className={`px-1 py-0.5 ${tint}`}>
                                        <input key={`${i}|${c}|${cur}`} defaultValue={cur}
                                               onBlur={e => { if (e.target.value !== cur) commitCell(i, c, e.target.value); }}
                                               className="w-full min-w-[90px] bg-transparent px-1 py-0.5 rounded border border-transparent focus:border-blue-400 focus:bg-white outline-none" />
                                      </td>
                                    );
                                  })}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      <div className="flex items-center justify-between text-sm">
                        <button disabled={page === 0} onClick={() => setPage(p => p - 1)} className="border px-3 py-1 rounded-lg disabled:opacity-40">Previous</button>
                        <span className="text-slate-500">Page {page + 1} of {totalPages}</span>
                        <button disabled={page >= totalPages - 1} onClick={() => setPage(p => p + 1)} className="border px-3 py-1 rounded-lg disabled:opacity-40">Next</button>
                      </div>
                    </div>
                  )}

                  {/* COMPARE */}
                  {tab === "compare" && (
                    <div className="grid md:grid-cols-2 gap-4">
                      <div>
                        <p className="font-semibold text-sm mb-1">Uploaded file (first 10 rows)</p>
                        <PreviewTable rows={session.rawPreview}
                                      cols={[...new Set(session.rawPreview.flatMap(r => Object.keys(r)))]} />
                      </div>
                      <div>
                        <p className="font-semibold text-sm mb-1">Modified file (first 10 rows)</p>
                        <PreviewTable rows={session.rows.slice(0, 10)} cols={dataCols} />
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* FOOTER */}
            <div className="px-6 py-4 border-t bg-slate-50 flex flex-wrap items-center justify-between gap-3">
              {session.status === "rejected" ? (
                <>
                  <button onClick={downloadTemplate} className="border px-4 py-2 rounded-lg text-sm bg-white">Download blank template</button>
                  <div className="flex gap-3">
                    <button onClick={() => setSession(null)} className="border px-4 py-2 rounded-lg bg-white">Close</button>
                    <button onClick={() => { setSession(null); setTimeout(() => document.getElementById("upload-file-input")?.click(), 0); }}
                            className="brand-gradient text-white px-4 py-2 rounded-lg">Choose another file</button>
                  </div>
                </>
              ) : pending && (
                <>
                  <div className="flex flex-wrap gap-2">
                    <button onClick={downloadCorrectedCsv} className="border px-3 py-2 rounded-lg text-sm bg-white">Download corrected CSV</button>
                    <button onClick={downloadCorrectedXlsx} className="border px-3 py-2 rounded-lg text-sm bg-white">Download corrected Excel</button>
                    <button onClick={downloadChangeReport} className="border px-3 py-2 rounded-lg text-sm bg-white">Download change report</button>
                  </div>
                  <div className="flex items-center gap-3">
                    {pending.duplicates.length - updateCount > 0 && (
                      <span className="text-xs text-slate-500">{pending.duplicates.length - updateCount} already there, will be skipped</span>
                    )}
                    <button onClick={() => { setSession(null); setMessage("Upload cancelled."); }} className="border px-4 py-2 rounded-lg bg-white">Cancel</button>
                    <button disabled={saving || (pending.accepted.length === 0 && updateCount === 0)}
                            onClick={() => saveResult(pending)}
                            className="brand-gradient text-white px-5 py-2 rounded-lg disabled:opacity-50">
                      {saving ? "Uploading…" : `Upload ${pending.accepted.length} new${updateCount ? ` + update ${updateCount}` : ""}`}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
        )}
    </div>
);
}

// ======================================
// LEAVE REQUESTS
// ======================================


function LeavePanel({ user }) {
    const [reason, setReason] = useState("");
    const [from, setFrom] = useState("");
    const [to, setTo] = useState("");
    const [message, setMessage] = useState("");

    const [history, setHistory] = useState(() =>
        getData("crm_requests").filter(
            r => r.type === "Leave" &&
                 String(r.salesId) === String(user.id)
        )
    );

    function refreshHistory() {
        const allRequests = getData("crm_requests");

        setHistory(
            allRequests.filter(
                r => r.type === "Leave" &&
                     String(r.salesId) === String(user.id)
            )
        );
    }

    function submitLeave(e) {
        e.preventDefault();

        if (to < from) {
            setMessage("End date must be on or after start date.");
            return;
        }

        const requests = getData("crm_requests");

        const newRequest = {
            id: Date.now(),
            salesId: user.id,
            type: "Leave",
            reason,
            from,
            to,
            status: "Pending",
            createdAt: new Date().toISOString()
        };

        requests.push(newRequest);

        saveData("crm_requests", requests);

        setReason("");
        setFrom("");
        setTo("");
        setMessage("Leave request submitted successfully.");

        refreshHistory();
    }

    function getStatusStyle(status) {
        if (status === "Approved") {
            return "bg-green-100 text-green-700";
        }

        if (status === "Rejected") {
            return "bg-red-100 text-red-700";
        }

        return "bg-yellow-100 text-yellow-700";
    }

    return (
        <div className="space-y-6">

            <form
                onSubmit={submitLeave}
                className="bg-white p-7 rounded-2xl max-w-xl card-shadow"
            >
                <h2 className="text-2xl font-bold text-slate-900 mb-5">
                    Apply for Leave
                </h2>

                <label className="block mb-2">Reason</label>

                <textarea
                    required
                    value={reason}
                    onChange={e => setReason(e.target.value)}
                    className="border p-3 rounded-lg w-full mb-4"
                    placeholder="Enter reason for leave"
                />

                <label className="block mb-2">From</label>

                <input
                    required
                    type="date"
                    value={from}
                    min={new Date().toISOString().slice(0, 10)}
                    onChange={e => setFrom(e.target.value)}
                    className="border p-3 rounded-lg w-full mb-4"
                />

                <label className="block mb-2">To</label>

                <input
                    required
                    type="date"
                    value={to}
                    min={from || new Date().toISOString().slice(0, 10)}
                    onChange={e => setTo(e.target.value)}
                    className="border p-3 rounded-lg w-full mb-4"
                />

                <button
                    type="submit"
                    className="brand-gradient text-white px-5 py-3 rounded-lg"
                >
                    Submit Leave Request
                </button>

                {message && (
                    <p className="mt-4 text-sm text-blue-600">
                        {message}
                    </p>
                )}
            </form>

            <div className="bg-white p-6 rounded-2xl card-shadow">

                <div className="flex justify-between items-center mb-5">
                    <h2 className="text-2xl font-bold text-slate-900">
                        Leave Request History
                    </h2>

                    <button
                        type="button"
                        onClick={refreshHistory}
                        className="text-blue-600 text-sm font-semibold"
                    >
                        Refresh Status
                    </button>
                </div>

                {history.length === 0 ? (
                    <p className="text-slate-500">
                        You have not submitted any leave requests.
                    </p>
                ) : (
                    <div className="space-y-4">

                        {[...history].reverse().map(request => (
                            <div
                                key={request.id}
                                className="border rounded-xl p-4"
                            >
                                <div className="flex flex-wrap justify-between gap-3">

                                    <div>
                                        <p className="font-semibold">
                                            {request.reason}
                                        </p>

                                        <p className="text-sm text-slate-500 mt-2">
                                            Leave period: {request.from} to {request.to}
                                        </p>

                                        <p className="text-xs text-slate-400 mt-1">
                                            Submitted: {
                                                request.createdAt
                                                    ? new Date(request.createdAt).toLocaleString()
                                                    : "Date unavailable"
                                            }
                                        </p>

                                        {request.decidedAt && (
                                            <p className="text-xs text-slate-400 mt-1">
                                                Decision date: {
                                                    new Date(request.decidedAt).toLocaleString()
                                                }
                                            </p>
                                        )}
                                    </div>

                                    <span
                                        className={`px-3 py-1 rounded-full text-sm font-semibold h-fit ${getStatusStyle(request.status)}`}
                                    >
                                        {request.status}
                                    </span>

                                </div>
                            </div>
                        ))}

                    </div>
                )}

            </div>

        </div>
    );
}

// ======================================
// MANAGER REQUESTS
// ======================================


function RequestsPanel() {
    const [requests, setRequests] = useState(() =>
        getData("crm_requests")
    );

    function updateRequest(id, status) {
        const updated = getData("crm_requests").map(r =>
            r.id === id
                ? {
                    ...r,
                    status,
                    decidedAt: new Date().toISOString()
                }
                : r
        );

        saveData("crm_requests", updated);
        if (status === "Approved") scanAllocations("leave-approved");
        setRequests(updated);
    }

    function getStatusStyle(status) {
        if (status === "Approved") {
            return "bg-green-100 text-green-700";
        }

        if (status === "Rejected") {
            return "bg-red-100 text-red-700";
        }

        return "bg-yellow-100 text-yellow-700";
    }

    const leaveRequests = requests.filter(
        r => r.type === "Leave"
    );

    return (
        <div className="bg-white p-6 rounded-2xl card-shadow">

            <h2 className="text-2xl font-bold text-slate-900 mb-5">
                Sales Representative Requests
            </h2>

            {leaveRequests.length === 0 ? (
                <p className="text-slate-500">
                    No leave requests submitted yet.
                </p>
            ) : (
                <div className="space-y-4">

                    {[...leaveRequests].reverse().map(r => (
                        <div
                            key={r.id}
                            className="border rounded-xl p-5"
                        >
                            <div className="flex flex-wrap justify-between gap-3">

                                <div>
                                    <p className="font-semibold">
                                        Leave Request
                                    </p>

                                    <p className="text-sm text-slate-600 mt-1">
                                        Sales ID: {r.salesId}
                                    </p>

                                    <p className="text-sm text-slate-600">
                                        Reason: {r.reason}
                                    </p>

                                    <p className="text-sm text-slate-600 mt-1">
                                        Period: {r.from} to {r.to}
                                    </p>

                                    <p className="text-xs text-slate-400 mt-2">
                                        Submitted: {
                                            r.createdAt
                                                ? new Date(r.createdAt).toLocaleString()
                                                : "Date unavailable"
                                        }
                                    </p>

                                    {r.decidedAt && (
                                        <p className="text-xs text-slate-400 mt-1">
                                            Decision made: {
                                                new Date(r.decidedAt).toLocaleString()
                                            }
                                        </p>
                                    )}
                                </div>

                                <span
                                    className={`px-3 py-1 rounded-full text-sm font-semibold h-fit ${getStatusStyle(r.status)}`}
                                >
                                    {r.status}
                                </span>

                            </div>

                            {r.status === "Pending" && (
                                <div className="flex gap-3 mt-4">

                                    <button
                                        type="button"
                                        onClick={() => updateRequest(r.id, "Approved")}
                                        className="bg-green-600 hover:bg-green-700 text-white px-4 py-2 rounded-lg"
                                    >
                                        Approve
                                    </button>

                                    <button
                                        type="button"
                                        onClick={() => updateRequest(r.id, "Rejected")}
                                        className="bg-red-600 hover:bg-red-700 text-white px-4 py-2 rounded-lg"
                                    >
                                        Reject
                                    </button>

                                </div>
                            )}

                        </div>
                    ))}

                </div>
            )}

        </div>
    );
}


// ======================================
// FOLLOW-UP MANAGEMENT
// ======================================

function FollowupPanel({ user, onAttend, onCustomerReschedule }) {
        const [tab, setTab] = useState("interested");

    const isCallbackRequested = item =>
        item.reason === "Customer requested a callback";
    const [items, setItems] = useState(() => {
        upgradeInterestedFollowups(user.id);
        return getData("crm_followups");
    });

    const [editingId, setEditingId] = useState(null);
    const [newDate, setNewDate] = useState("");
    const [message, setMessage] = useState("");

    function refreshItems(updated) {
        setItems(updated);
        saveData("crm_followups", updated);
    }

    function getCategory(item) {
                if (item.status === "Completed" || item.status === "Closed") return "Completed";

        const due = new Date(item.dueAt);
        const now = new Date();

        if (Number.isNaN(due.getTime())) return "Upcoming";

        if (due < now) return "Overdue";

        if (
            due.getFullYear() === now.getFullYear() &&
            due.getMonth() === now.getMonth() &&
            due.getDate() === now.getDate()
        ) {
            return "Due Today";
        }

        return "Upcoming";
    }

    function completeFollowup(id) {
        const updated = items.map(item =>
            item.id === id
                ? {
                    ...item,
                    status: "Completed",
                    completedAt: new Date().toISOString()
                }
                : item
        );

        refreshItems(updated);
        setEditingId(null);
        setMessage("Follow-up marked as completed.");
    }

    function startReschedule(item) {
        const date = new Date(item.dueAt);

        if (Number.isNaN(date.getTime())) {
            setMessage("This follow-up has an invalid date.");
            return;
        }

        const localDate = new Date(
            date.getTime() - date.getTimezoneOffset() * 60000
        ).toISOString().slice(0, 16);

        setNewDate(localDate);
        setEditingId(item.id);
        setMessage("");
    }

    function saveReschedule(id) {
        if (!newDate) {
            setMessage("Please select a new callback date and time.");
            return;
        }

        const selectedDate = new Date(newDate);

        if (
            Number.isNaN(selectedDate.getTime()) ||
            selectedDate <= new Date()
        ) {
            setMessage("Select a future date and time.");
            return;
        }

        const updated = items.map(item =>
            item.id === id
                ? {
                    ...item,
                    dueAt: selectedDate.toISOString(),
                    status: "Pending",
                                        rescheduledAt: new Date().toISOString(),
                    ...(item.isCustomerCallback
                        ? {
                            callbackStatus: CALLBACK_STATUS.PENDING,
                            callbackHistory: [
                                ...(Array.isArray(item.callbackHistory)
                                    ? item.callbackHistory
                                    : []),
                                {
                                    type: "Internal Change",
                                    previousDueAt: item.dueAt,
                                    dueAt: selectedDate.toISOString(),
                                    reason: "Representative changed the schedule (internal reason)",
                                    recordedAt: new Date().toISOString(),
                                    recordedBy: user.id
                                }
                            ]
                        }
                        : {})
                }
                : item
        );

        refreshItems(updated);
        setEditingId(null);
        setNewDate("");
        setMessage("Follow-up rescheduled successfully.");
    }

        const allMine = items
        .filter(item => item.salesId === user.id)
        .sort((a, b) => new Date(a.dueAt) - new Date(b.dueAt));

    const callbackCount = allMine.filter(isCallbackRequested).length;
    const interestedCount = allMine.length - callbackCount;

    const myItems = allMine.filter(item =>
        tab === "callback" ? isCallbackRequested(item) : !isCallbackRequested(item)
    );

    const categories = [
        "Overdue",
        "Due Today",
        "Upcoming",
        "Completed"
    ];

    return (
        <div className="space-y-6">
            <div>
                <h2 className="text-2xl font-bold text-slate-900">
                    Follow-up Management
                </h2>

                <p className="text-slate-500 mt-1">
                    Manage callbacks generated from your customer calls.
                </p>
            </div>
                        <div className="flex flex-wrap gap-2">
                {[
                    ["interested", "Interested / No Answer", interestedCount],
                    ["callback", "Callback Requested", callbackCount]
                ].map(([key, label, count]) => (
                    <button
                        key={key}
                        type="button"
                        onClick={() => { setTab(key); setMessage(""); setEditingId(null); }}
                        className={`px-4 py-2 rounded-xl text-sm font-semibold border transition-colors ${
                            tab === key
                                ? "brand-gradient text-white border-transparent"
                                : "bg-white text-slate-600 border-slate-200 hover:bg-slate-50"
                        }`}
                    >
                        {label}
                        <span className="ml-2 text-xs opacity-80">({count})</span>
                    </button>
                ))}
            </div>

            <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
                {categories.map(category => (
                    <div
                        key={category}
                        className="bg-white p-5 rounded-2xl card-shadow"
                    >
                        <p className="text-sm text-slate-500">
                            {category}
                        </p>

                        <p className="text-3xl font-bold mt-2">
                            {
                                myItems.filter(
                                    item => getCategory(item) === category
                                ).length
                            }
                        </p>
                    </div>
                ))}
            </div>

            {message && (
                <div className="bg-blue-50 text-blue-700 p-3 rounded-xl text-sm">
                    {message}
                </div>
            )}

            {categories.map(category => {
                const categoryItems = myItems.filter(
                    item => getCategory(item) === category
                );

                if (categoryItems.length === 0) return null;

                return (
                    <div
                        key={category}
                        className="bg-white rounded-2xl p-5 card-shadow"
                    >
                        <h3 className="text-lg font-bold text-slate-900 mb-4">
                            {category}
                        </h3>

                        <div className="space-y-4">
                            {categoryItems.map(item => (
                                <div
                                    key={item.id}
                                    className="border rounded-xl p-4"
                                >
                                    <div className="flex flex-col md:flex-row md:justify-between gap-3">
                                        <div>
                                            <p className="font-semibold">
                                                {item.customerName || "Customer"}
                                            </p>

                                            <p className="text-sm text-slate-500 mt-1">
                                                Callback:{" "}
                                                {new Date(item.dueAt).toLocaleString()}
                                            </p>

                                            <p className="text-sm text-slate-500 mt-1">
                                                Reason: {item.reason || "Customer follow-up"}
                                            </p>

                                            {item.callbackNumber > 0 && (
                                                <p className="text-xs text-slate-400 mt-1">
                                                    Attempt: {item.callbackNumber}
                                                </p>
                                            )}
                                        </div>

                                            {item.status !== "Completed" && item.status !== "Closed" && (
                                            <div className="flex flex-wrap gap-2">
                                                {item.isCustomerCallback ? (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => onAttend && onAttend(item)}
                                                            className="bg-green-600 text-white px-3 py-2 rounded-lg text-sm"
                                                        >
                                                            Attend Call
                                                        </button>

                                                        <button
                                                            type="button"
                                                            onClick={() => onCustomerReschedule && onCustomerReschedule(item)}
                                                            className="brand-gradient text-white px-3 py-2 rounded-lg text-sm"
                                                        >
                                                            Reschedule
                                                        </button>

                                                       
                                                    </>
                                                ) : (
                                                    <>
                                                        <button
                                                            type="button"
                                                            onClick={() => completeFollowup(item.id)}
                                                            className="bg-green-600 text-white px-3 py-2 rounded-lg text-sm"
                                                        >
                                                            Mark Completed
                                                        </button>

                                                        <button
                                                            type="button"
                                                            onClick={() => startReschedule(item)}
                                                            className="brand-gradient text-white px-3 py-2 rounded-lg text-sm"
                                                        >
                                                            Reschedule
                                                        </button>
                                                    </>
                                                )}
                                            </div>
                                        )}
                                    </div>
                                    <CallbackDetails item={item} />

                                    {editingId === item.id && (
                                        <div className="mt-4 flex flex-col sm:flex-row gap-2">
                                            <input
                                                type="datetime-local"
                                                value={newDate}
                                                onChange={e => setNewDate(e.target.value)}
                                                className="border rounded-lg p-2"
                                            />

                                            <button
                                                type="button"
                                                onClick={() => saveReschedule(item.id)}
                                                className="brand-gradient text-white px-4 py-2 rounded-lg"
                                            >
                                                Save Date
                                            </button>

                                            <button
                                                type="button"
                                                onClick={() => setEditingId(null)}
                                                className="border px-4 py-2 rounded-lg"
                                            >
                                                Cancel
                                            </button>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>
                    </div>
                );
            })}

            {myItems.length === 0 && (
                <div className="bg-white rounded-2xl p-8 text-center text-slate-500 card-shadow">
                {tab === "callback"
    ? "No callback-requested follow-ups right now."
    : "No interested / no-answer follow-ups right now."}
                </div>
            )}
        </div>
    );
}

// ======================================
// CALL OUTCOME (opens from the Customers table)
// ======================================

async function runIntentVerification(call) {
    try {
        const response = await API.post("/ai/intent-verification", {
    notes: call.notes,
    savedOutcome: call.outcome
});

        if (!response.data.success) {
            throw new Error("AI verification failed");
        }

        const existingResults = getData(
            "crm_intent_verifications"
        );

        const updatedResults = [
            ...existingResults.filter(
                item => String(item.callId) !== String(call.id)
            ),
            {
                ...response.data,
                callId: call.id,
                customerId: call.customerId,
                customerName: call.customerName,
                salesId: call.salesId,
                verifiedAt: new Date().toISOString()
            }
        ];

        saveData(
            "crm_intent_verifications",
            updatedResults
        );

        // Update the saved call's verification status
        const updatedLogs = getData("crm_call_logs").map(log =>
            String(log.id) === String(call.id)
                ? {
                    ...log,
                    verificationStatus: "Completed"
                }
                : log
        );

        saveData("crm_call_logs", updatedLogs);

    } catch (error) {
        console.error(
            "Automatic intent verification failed:",
            error
        );

        const updatedLogs = getData("crm_call_logs").map(log =>
            String(log.id) === String(call.id)
                ? {
                    ...log,
                    verificationStatus: "Failed"
                }
                : log
        );

        saveData("crm_call_logs", updatedLogs);
    }
}
const DETAIL_SECTIONS = [
    {
        title: "Product",
        fields: [
            ["product_interest", "Product Interest"],
            ["existing_products", "Existing Products"],
            ["requested_amount", "Requested Amount", "money"]
        ]
    },
    {
        title: "Profile",
        fields: [
            ["city", "City"],
            ["age", "Age"],
            ["employment_type", "Employment"],
            ["monthly_income", "Monthly Income", "money"],
            ["credit_score", "Credit Score"]
        ]
    },
    {
        title: "Engagement",
        fields: [
            ["website_visits", "Website Visits"],
            ["website_time_seconds", "Time on Website", "seconds"],
            ["days_since_last_contact", "Days Since Last Contact"],
            ["interest", "Interest Level"]
        ]
    },
    {
        title: "Lead",
        fields: [
            ["preferred_time", "Preferred Time"],
            ["lead_status", "Lead Status"],
            ["propensity_tier_demo", "Propensity Tier"]
        ]
    }
];

function CustomerDetailsCard({ customer }) {
    const hasValue = v => v !== undefined && v !== null && String(v).trim() !== "";

    const valueOf = key =>
        key === "preferred_time"
            ? customer.preferred_time || customer.preferredTime
            : customer[key];

    const format = (value, kind) => {
        const n = Number(String(value).replace(/,/g, ""));
        if (kind === "money" && Number.isFinite(n)) return `₹${n.toLocaleString("en-IN")}`;
        if (kind === "seconds" && Number.isFinite(n)) {
            return n >= 60 ? `${Math.floor(n / 60)} min ${n % 60} sec` : `${n} sec`;
        }
        return String(value);
    };

    const sections = DETAIL_SECTIONS
        .map(section => ({
            title: section.title,
            items: section.fields
                .map(([key, label, kind]) => [label, valueOf(key), kind])
                .filter(([, value]) => hasValue(value))
        }))
        .filter(section => section.items.length > 0);

    const product = customer.product_interest;
    const score = Number(customer.propensity);

    return (
        <div className="mb-5 rounded-2xl border border-slate-200 overflow-hidden shadow-sm">

            {/* HEADER */}
            <div className="brand-gradient flex items-center gap-3 p-4 text-white">
                <div className="w-11 h-11 shrink-0 rounded-full bg-white/20 flex items-center justify-center text-lg font-bold">
                    {String(customer.name || "?").trim().charAt(0).toUpperCase()}
                </div>

                <div className="min-w-0 flex-1">
                    <p className="font-bold text-base truncate">{customer.name}</p>
                    <p className="text-xs text-white/80 truncate">
                        {product || "Customer"}
                    </p>
                </div>

                {Number.isFinite(score) && hasValue(customer.propensity) && (
                    <span className="shrink-0 rounded-full bg-white px-3 py-1 text-xs font-bold text-blue-700">
                        Propensity {score}%
                    </span>
                )}
            </div>

            {/* PRIVACY NOTE */}
            <div className="flex items-center gap-2 border-b border-amber-100 bg-amber-50 px-4 py-2 text-xs text-amber-800">
                <span>🔒</span>
                Phone number and email are hidden for privacy
            </div>

            {/* DETAILS */}
            <div className="space-y-4 bg-white p-4">
                {sections.map(section => (
                    <div key={section.title}>
                        <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-blue-600">
                            {section.title}
                        </p>

                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                            {section.items.map(([label, value, kind]) => (
                                <div
                                    key={label}
                                    className="rounded-xl bg-slate-50 px-3 py-2"
                                >
                                    <p className="text-[11px] text-slate-400">{label}</p>
                                    <p className="text-sm font-semibold text-slate-800 break-words">
                                        {format(value, kind)}
                                    </p>
                                </div>
                            ))}
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
}
function CallModal({
    customer,
    user,
    attendCallback,
    onAttendDone,
    onRefresh,
    onClose
}) {
    const customerId = customer.id;

    // ask  = "Did the customer answer?"
    // form = call outcome + call notes (only when the answer is Yes)
    // done = result message
    const [step, setStep] = useState("ask");
    const [chosenOutcome, setChosenOutcome] = useState("Interested");
    const [callbackDate, setCallbackDate] = useState("");
    const [customerMessage, setCustomerMessage] = useState("");
    const [notes, setNotes] = useState("");
    const [message, setMessage] = useState("");
    const [error, setError] = useState("");
    const [reviewNotice, setReviewNotice] = useState("");

    // The callback being attended (read fresh from storage).
    const attendingItem =
        attendCallback &&
        String(attendCallback.customerId) === String(customerId)
            ? getData("crm_followups").find(
                f => f.id === attendCallback.followupId &&
                     f.status !== "Completed"
            ) || null
            : null;

    function saveCall(e, forcedOutcome) {
        if (e && e.preventDefault) e.preventDefault();

        // "No Answer" is saved straight from the first question;
        // otherwise the outcome chosen in the form is used.
        const outcome = forcedOutcome || chosenOutcome;

        setMessage("");
        setError("");

        if (
            outcome === "Callback Requested" &&
            !callbackDate
        ) {
            setError("Please enter the requested callback date and time.");
            return;
        }

        const now = new Date();

        let dueAt = null;
        let followupReason = "";
        let callbackNumber = 0;
        
        // Extra callback details (filled only for "Callback Requested")
        let callbackExtra = {};
                let reassignmentCreated = false;

        if (
            outcome === "Callback Requested" &&
            !customerMessage.trim()
        ) {
            setError("Please enter the customer's message or reason for the callback.");
            return;
        }

        const previousAttempts = Number(customer.callbacks || 0);

        if (outcome === "No Answer") {
            callbackNumber = previousAttempts + 1;

            if (callbackNumber <= 3) {
                const intervals = [2, 24, 72];

                dueAt = new Date(
                    now.getTime() +
                    intervals[callbackNumber - 1] * 60 * 60 * 1000
                );

                followupReason = "Automatic callback after no answer";
            }
        }

        if (outcome === "Interested") {
            dueAt = new Date(
                now.getTime() + 24 * 60 * 60 * 1000
            );

            followupReason = "Follow-up with interested customer";
        }

        if (outcome === "Callback Requested") {
            dueAt = new Date(callbackDate);

            if (
                Number.isNaN(dueAt.getTime()) ||
                dueAt <= now
            ) {
                setError("Callback date and time must be in the future.");
                return;
            }

            followupReason = "Customer requested a callback";
            
            callbackExtra = {
                isCustomerCallback: true,
                callbackStatus: CALLBACK_STATUS.PENDING,
                originalDueAt: dueAt.toISOString(),
                customerMessage: customerMessage.trim(),
                callNotes: notes.trim(),
                customerRescheduleCount: 0,
                callbackHistory: [
                    {
                        type: "Original",
                        dueAt: dueAt.toISOString(),
                        reason: customerMessage.trim(),
                        recordedAt: now.toISOString(),
                        recordedBy: user.id
                    }
                ]
            };
        }
        // ---- Attend Call flow ----
        // Only counts if the rep is still on the customer they chose to attend.
        const attendedItem =
            attendCallback && attendCallback.customerId === customerId
                ? getData("crm_followups").find(
                    f => f.id === attendCallback.followupId &&
                         f.status !== "Completed"
                ) || null
                : null;

        // Interested follow-ups work like callbacks: Attend Call, Reschedule
        // and the reminder popup. An earlier reschedule count is kept.
        if (outcome === "Interested") {
            callbackExtra = {
                isCustomerCallback: true,
                callbackStatus: CALLBACK_STATUS.PENDING,
                originalDueAt:
                    attendedItem?.originalDueAt || dueAt.toISOString(),
                customerMessage: "",
                callNotes: notes.trim(),
                customerRescheduleCount: Number(
                    attendedItem?.customerRescheduleCount || 0
                ),
                callbackHistory: [
                    ...(Array.isArray(attendedItem?.callbackHistory)
                        ? attendedItem.callbackHistory
                        : []),
                    {
                        type: attendedItem ? "Internal Change" : "Original",
                        previousDueAt: attendedItem?.dueAt,
                        dueAt: dueAt.toISOString(),
                        reason: followupReason,
                        recordedAt: now.toISOString(),
                        recordedBy: user.id
                    }
                ]
            };
        }
        if (outcome === "No Answer" && dueAt) {
    callbackExtra = {
        isCustomerCallback: true,
        callbackStatus: CALLBACK_STATUS.PENDING,
        originalDueAt:
            attendedItem?.originalDueAt || dueAt.toISOString(),
        customerMessage: "",
        callNotes: "",
        customerRescheduleCount: Number(
            attendedItem?.customerRescheduleCount || 0
        ),
        callbackHistory: [
            ...(Array.isArray(attendedItem?.callbackHistory)
                ? attendedItem.callbackHistory
                : []),
            {
                type: attendedItem ? "Internal Change" : "Original",
                previousDueAt: attendedItem?.dueAt,
                dueAt: dueAt.toISOString(),
                reason: followupReason,
                recordedAt: now.toISOString(),
                recordedBy: user.id
            }
        ]
    };
}

        if (attendedItem && outcome === "Callback Requested") {
            // The customer asked for another time: continue the SAME history.
            callbackExtra = {
                ...callbackExtra,
                originalDueAt:
                    attendedItem.originalDueAt || attendedItem.dueAt,
                previousCallbackId: attendedItem.id,
                customerRescheduleCount:
                    Number(attendedItem.customerRescheduleCount || 0) + 1,
                callbackHistory: [
                    ...(Array.isArray(attendedItem.callbackHistory)
                        ? attendedItem.callbackHistory
                        : []),
                    {
                        type: "Customer Reschedule",
                        previousDueAt: attendedItem.dueAt,
                        dueAt: dueAt.toISOString(),
                        reason: customerMessage.trim(),
                        recordedAt: now.toISOString(),
                        recordedBy: user.id
                    }
                ]
            };
        }
                // Prevent two open callbacks for the same customer.
        if (outcome === "Callback Requested" && !attendedItem) {
            const alreadyOpen = getData("crm_followups").find(
                f => String(f.customerId) === String(customerId) &&
                     isCallbackOpen(f)
            );

            if (alreadyOpen) {
                setError(
                    `This customer already has an open callback (${formatCallbackTime(alreadyOpen.dueAt)}). Attend or reschedule it from Follow-ups instead of creating a new one.`
                );
                return;
            }
        }
                // If the customer's latest callback was Missed or Customer Unavailable,
        // the new callback continues its count and history (not counted again).
        if (outcome === "Callback Requested" && !attendedItem) {
            const lastCallback = getData("crm_followups")
                .filter(
                    f => String(f.customerId) === String(customerId) &&
                         isCustomerCallback(f)
                )
                .sort(
                    (a, b) =>
                        new Date(b.createdAt || b.dueAt) -
                        new Date(a.createdAt || a.dueAt)
                )[0];

            if (
                lastCallback &&
                (lastCallback.callbackStatus === CALLBACK_STATUS.MISSED ||
                 lastCallback.callbackStatus === CALLBACK_STATUS.CUSTOMER_UNAVAILABLE)
            ) {
                callbackExtra = {
                    ...callbackExtra,
                    originalDueAt:
                        lastCallback.originalDueAt || lastCallback.dueAt,
                    previousCallbackId: lastCallback.id,
                    customerRescheduleCount: Number(
                        lastCallback.customerRescheduleCount || 0
                    ),
                    callbackHistory: [
                        ...(Array.isArray(lastCallback.callbackHistory)
                            ? lastCallback.callbackHistory
                            : []),
                        {
                            type: "Internal Change",
                            previousDueAt: lastCallback.dueAt,
                            dueAt: dueAt.toISOString(),
                            reason: `New callback after a ${String(lastCallback.callbackStatus).toLowerCase()} callback: ${customerMessage.trim()}`,
                            recordedAt: now.toISOString(),
                            recordedBy: user.id
                        }
                    ]
                };
            }
        }
        // Update customer information.
        const allCustomers = getData("crm_customers");

        const updatedCustomers = allCustomers.map(c => {
            if (c.id !== customerId) return c;

            const updated = {
                ...c,
                lastCallAt: now.toISOString(),
                lastCallOutcome: outcome,
                lastCallNotes: notes
            };

            if (outcome === "No Answer") {
                updated.callbacks = callbackNumber;

                if (callbackNumber >= 3) {
                    updated.status = "On Hold";
                    updated.onHold = true;
                    updated.redFlag = true;
                }
            }

            if (outcome === "Interested") {
                updated.status = "Interested";
            }

            if (outcome === "Not Interested") {
                updated.status = "Not Interested";
            }

            if (outcome === "Sale") {
                updated.status = "Converted";
                updated.onHold = false;
                updated.redFlag = false;
            }

            if (outcome === "Callback Requested") {
                updated.status = "Follow-up";
            }

            return updated;
        });

        saveData("crm_customers", updatedCustomers);
        if (onRefresh) {
    onRefresh();
}
        // Save call history before starting the independent AI check.
        const logs = getData("crm_call_logs") || [];

        const newCall = {
            id: Date.now(),
            customerId,
            customerName: customer.name,
            salesId: user.id,
            outcome,
            notes: notes.trim(),
                        customerMessage:
                outcome === "Callback Requested" ? customerMessage.trim() : "",
            requestedCallbackAt:
                outcome === "Callback Requested"
                    ? callbackExtra.originalDueAt || null
                    : null,
            date: now.toISOString(),
            verificationStatus: outcome === "No Answer" ? "Not Applicable" : (
                notes.trim().length >= 20 &&
                !/\[[^\]]+\]/.test(notes)
            ) ? "Pending" : "Insufficient Notes"
        };

        logs.push(newCall);
        
        // Complete the attended callback ONLY NOW, after the result is saved.
        if (attendedItem) {
            const completedFollowups = getData("crm_followups").map(f =>
                f.id === attendedItem.id
                    ? {
                        ...f,
                        status: outcome === "No Answer" ? "Closed" : "Completed",
                        callbackStatus:
                            outcome === "No Answer"
                                ? CALLBACK_STATUS.CUSTOMER_UNAVAILABLE
                                : CALLBACK_STATUS.COMPLETED,
                        completedAt: now.toISOString(),
                        completedBy: user.id,
                        completedByCallId: newCall.id,
                        completionOutcome: outcome
                    }
                    : f
            );

            saveData("crm_followups", completedFollowups);

            if (onAttendDone) onAttendDone();
        }
        saveData("crm_call_logs", logs);

        // Template prompts such as [e.g. ...] are not customer evidence.
        // Run AI only when the rep has entered an actual conversation summary.
        const hasUsableNotes =
            outcome !== "No Answer" &&   // only when the customer answered
            newCall.notes.length >= 20 &&
            !/\[[^\]]+\]/.test(newCall.notes);

        if (hasUsableNotes) {
            runIntentVerification(newCall);
        }

        // Generate a follow-up when applicable.
        if (dueAt) {
            const followups = getData("crm_followups");

            followups.push({
                id: Date.now() + 1,
                customerId,
                customerName: customer.name,
                salesId: user.id,
                dueAt: dueAt.toISOString(),
                status: "Pending",
                reason: followupReason,
                                ...callbackExtra,
                callbackNumber:
                    outcome === "No Answer"
                        ? callbackNumber
                        : 0,
                createdAt: now.toISOString()
            });

            saveData("crm_followups", followups);
            
            // 4th (or later) customer-requested reschedule: ask the Manager.
            if (
                outcome === "Callback Requested" &&
                Number(callbackExtra.customerRescheduleCount || 0) > 3
            ) {
                const savedCallback = followups[followups.length - 1];

                reassignmentCreated = Boolean(
                    createCallbackReassignmentRequest(savedCallback)
                );

                setReviewNotice(
                    `This customer has now asked to reschedule ${savedCallback.customerRescheduleCount} times. The request has been sent to the Manager for review. The customer has NOT been transferred automatically - the Manager will decide.`
                );
            }
        }

        if (
            outcome === "No Answer" &&
            callbackNumber >= 3
        ) {
            setMessage(
                "Third unsuccessful attempt recorded. Customer has been placed on hold. No further automatic callback was scheduled."
            );
        } else if (dueAt) {
            setMessage(
                `Call saved. Follow-up scheduled for ${dueAt.toLocaleString()}.`
            );
        } else {
            setMessage("Call outcome saved successfully.");
        }
                if (reassignmentCreated) {
            setMessage(previous =>
                `${previous} This customer has now asked to reschedule more than 3 times, so a reassignment request was sent to the Manager. The customer has NOT been transferred automatically.`
            );
        }
        setStep("done");
    }

    return (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
            {reviewNotice && (
                <div className="relative z-[60]">
                    <CallbackNoticeModal
                        message={reviewNotice}
                        onClose={() => setReviewNotice("")}
                    />
                </div>
            )}
            <div className="bg-white rounded-2xl p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto">

                <div className="flex items-start justify-between gap-4 mb-5">
                    <div>
                        <h2 className="text-2xl font-bold text-slate-900">
                            Call Customer
                        </h2>
                        <p className="text-sm text-slate-500 mt-1">
                            {customer.name}
{customer.product_interest ? ` · ${customer.product_interest}` : ""}
                        </p>
                    </div>

                    <button
                        type="button"
                        onClick={onClose}
                        className="text-slate-400 hover:text-slate-600 text-xl leading-none"
                        aria-label="Close"
                    >
                        ✕
                    </button>
                </div>
                {step !== "done" && <CustomerDetailsCard customer={customer} />}
                {attendingItem && step !== "done" && (
                    <div className="mb-5 rounded-xl border border-green-200 bg-green-50 p-4 text-sm">
                        <p className="font-semibold text-green-800">
                            Attending scheduled callback
                        </p>

                        <p className="mt-1 text-green-900">
                            Scheduled: {formatCallbackTime(attendingItem.dueAt)}
                        </p>

                        <p className="mt-1 text-green-900 break-words">
                            Customer's message:{" "}
                            {attendingItem.customerMessage || "—"}
                        </p>

                        <p className="mt-2 text-xs text-green-700">
                            This callback is marked completed only after you
                            save the call result.
                        </p>

                        <button
                            type="button"
                            onClick={() => onAttendDone && onAttendDone()}
                            className="mt-2 text-xs underline text-green-800"
                        >
                            Cancel attending
                        </button>
                    </div>
                )}

                {step === "ask" && (
                    <>
                        <p className="font-medium mb-3">
                            Did the customer answer?
                        </p>

                        <div className="grid grid-cols-2 gap-3">
                            <button
                                type="button"
                                onClick={() => setStep("form")}
                                className="bg-green-600 text-white p-3 rounded-lg"
                            >
                                Yes
                            </button>

                            <button
                                type="button"
                                onClick={() => saveCall(null, "No Answer")}
                                className="bg-red-600 text-white p-3 rounded-lg"
                            >
                                No Answer
                            </button>
                        </div>

                        <button
                            type="button"
                            onClick={onClose}
                            className="w-full mt-4 text-slate-500"
                        >
                            Cancel
                        </button>
                    </>
                )}

                {step === "form" && (
                    <form onSubmit={saveCall}>
                        <label className="block mb-2 font-medium">
                            Call Outcome
                        </label>

                        <select
                            value={chosenOutcome}
                            onChange={e => setChosenOutcome(e.target.value)}
                            className="border p-3 rounded-lg w-full mb-5"
                        >
                            <option value="Interested">Interested</option>
                            <option value="Callback Requested">Callback Requested</option>
                            <option value="Not Interested">Not Interested</option>
                            <option value="Sale">Sale Completed</option>
                        </select>

                        {chosenOutcome === "Callback Requested" && (
                            <>
                                <label className="block mb-2 font-medium">
                                    Customer's Requested Callback Date and Time
                                </label>

                                <input
                                    type="datetime-local"
                                    required
                                    min={new Date(
                                        Date.now() - new Date().getTimezoneOffset() * 60000
                                    ).toISOString().slice(0, 16)}
                                    value={callbackDate}
                                    onChange={e => setCallbackDate(e.target.value)}
                                    className="border p-3 rounded-lg w-full mb-5"
                                />

                                <label className="block mb-2 font-medium">
                                    Customer's Message / Reason for Callback
                                </label>

                                <textarea
                                    required
                                    value={customerMessage}
                                    onChange={e => setCustomerMessage(e.target.value)}
                                    maxLength={500}
                                    placeholder='Example: "Please call me at 4 PM."'
                                    className="border p-3 rounded-lg w-full min-h-20 mb-5"
                                />
                            </>
                        )}

                        <label className="block mb-2 font-medium">
                            Call Notes
                        </label>

                        <textarea
                            value={notes}
                            onChange={e => setNotes(e.target.value)}
                            maxLength={3000}
                            placeholder="Enter the conversation summary or customer response..."
                            className="border p-3 rounded-lg w-full min-h-28 mb-2"
                        />

                        <p className="text-xs text-slate-400 mb-5">
                            These notes are used by Intent Verification.
                        </p>

                        <button
                            type="submit"
                            className="brand-gradient text-white p-3 rounded-lg w-full"
                        >
                            Save Call and Generate Follow-up
                        </button>

                        <button
                            type="button"
                            onClick={onClose}
                            className="w-full mt-3 text-slate-500"
                        >
                            Cancel
                        </button>
                    </form>
                )}

                {error && (
                    <div className="mt-4 bg-red-50 text-red-700 p-3 rounded-lg text-sm">
                        {error}
                    </div>
                )}

                {message && (
                    <div className="mt-4 bg-green-50 text-green-700 p-3 rounded-lg text-sm">
                        {message}
                    </div>
                )}

                {step === "done" && (
                    <button
                        type="button"
                        onClick={onClose}
                        className="mt-5 w-full border border-slate-300 text-slate-700 p-3 rounded-lg font-medium"
                    >
                        Done
                    </button>
                )}
            </div>
        </div>
    );
}

// ======================================
// AI CUSTOMER INTENT VERIFICATION UI
// ======================================

// Words in a customer's sentence that show each intent
const INTENT_CUES = {
    "Interested": /\b(interested|sounds (good|great|perfect)|go ahead|proceed|i('ll| will) (come|visit|be there|drop|bring)|(can|could) i (come|visit|apply)|need (the |a |some )?(funds|money|loan)|what('s| is| are)\b.*\b(rate|charge|interest|document)|how (much|soon)|which documents)/i,
    "Not Interested": /\b(not (really |that )?(interested|looking)|(don't|do not) (want|need)|no,? thank|too (high|expensive|costly)|already (have|took|got)|stop calling)/i,
    "Callback Requested": /\b(call (me )?(back|later|again|tomorrow|after|next)|(i'm|i am) (busy|driving|in a meeting)|not a good time)/i,
    "Sale": /\b(go ahead|proceed|i('ll| will) take|confirm|let's do it|book it)/i
};

// Highlights the sentences in one note line that support the AI prediction
function markEvidence(text, evidence, intent) {
    const cue = INTENT_CUES[intent];
    const quotes = [...String(evidence || "").matchAll(/["“]([^"“”]{8,})["”]/g)]
        .map(m => m[1].replace(/[.!?]+$/, "").toLowerCase());

    const sentences = text.match(/[^.!?]+[.!?]*\s*/g) || [text];

    return sentences.map((sentence, index) => {
        const plain = sentence.replace(/’/g, "'").toLowerCase();

        const supports =
            quotes.some(quote => sentence.toLowerCase().includes(quote)) ||
            Boolean(
                cue &&
                cue.test(plain) &&
                !(intent !== "Not Interested" && INTENT_CUES["Not Interested"].test(plain))
            );

        return supports ? (
            <mark key={index} className="rounded bg-yellow-200 px-1 font-semibold text-slate-900">
                {sentence}
            </mark>
        ) : (
            sentence
        );
    });
}

// Shows saved call notes in a neat, readable layout
function FormattedCallNotes({ notes, evidence, intent }) {
    const lines = String(notes || "")
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(Boolean);

    if (lines.length === 0) {
        return <p className="text-sm text-slate-500">No notes saved.</p>;
    }

    // If the notes name the speakers, highlight only what the customer said
    const hasSpeakers = lines.some(line => /^customer\s*:/i.test(line));

    return (
        <div className="rounded-xl border border-slate-200 divide-y divide-slate-100 overflow-hidden bg-white">
            {lines.map((line, index) => {
                const match = line.match(/^([A-Za-z][A-Za-z ]{1,24}):\s*(.*)$/);
                const fromCustomer =
                    !hasSpeakers || /^customer$/i.test(match?.[1].trim() || "");
                const show = value =>
                    fromCustomer ? markEvidence(value, evidence, intent) : value;

                return match ? (
                    <div key={index} className="flex gap-4 p-3 text-sm">
                        <span className="shrink-0 w-24 pt-0.5 text-xs font-bold uppercase tracking-wide text-indigo-600">
                            {match[1]}
                        </span>
                        <span className="text-slate-700 leading-6 break-words">
                            {show(match[2])}
                        </span>
                    </div>
                ) : (
                    <div key={index} className="p-3 text-sm leading-6 text-slate-700 break-words">
                        {show(line)}
                    </div>
                );
            })}
        </div>
    );
}
// Confidence colour: green = high, amber = medium, red = low
function confidenceStyle(value) {
    const n = Number(value);
    if (n >= 80) return "bg-green-100 text-green-700 border-green-200";
    if (n >= 60) return "bg-amber-100 text-amber-700 border-amber-200";
    return "bg-red-100 text-red-700 border-red-200";
}
const toPercent = v => {
    const n = Number(String(v).replace("%", ""));
    if (!Number.isFinite(n)) return null;
    return Math.round(n <= 1 ? n * 100 : n);
};

function ConfidenceBadge({ value }) {
    const n = toPercent(value);
    if (n === null) return <span style={{ color: "#94a3b8" }}>—</span>;

    const p =
        n >= 80 ? { bg: "#dcfce7", fg: "#15803d", bd: "#86efac" }    // green
        : n >= 60 ? { bg: "#fef3c7", fg: "#b45309", bd: "#fcd34d" }  // yellow
        : { bg: "#fee2e2", fg: "#b91c1c", bd: "#fca5a5" };           // red

    return (
        <span style={{
            background: p.bg, color: p.fg, border: `1px solid ${p.bd}`,
            borderRadius: 999, padding: "2px 10px", fontSize: 12,
            fontWeight: 700, display: "inline-block"
        }}>
            {n}% confidence
        </span>
    );
}
function IntentVerificationPanel({ user }) {

    const isManager = [
        "Manager",
        "Admin",
        "Super Admin"
    ].includes(user.role);

    const [logs, setLogs] = useState(
        () => getData("crm_call_logs")
    );

    const [results, setResults] = useState(
        () => getData("crm_intent_verifications")
    );

   
    const [error, setError] = useState("");
    const [filter, setFilter] = useState("All");
    const [viewLog, setViewLog] = useState(null);
        const [showNotes, setShowNotes] = useState(false);
    useEffect(() => {
        setLogs(getData("crm_call_logs"));
        setResults(getData("crm_intent_verifications"));
    }, []);

    const visibleLogs = logs
        .filter(log => isSameDay(log.date))   // today's call outcomes only
        .filter(log =>
            isManager || log.salesId === user.id
        )
        .filter(log =>
            filter === "All" || log.outcome === filter
        )
        .sort(
            (a, b) =>
                new Date(b.date) - new Date(a.date)
        );

    const resultById = Object.fromEntries(
        results.map(item => [
            String(item.callId),
            item
        ])
    );

    const verified = visibleLogs
        .map(log => resultById[String(log.id)])
        .filter(Boolean);

    const eligible = verified.filter(
        item => item.scoreEligible
    );

    const matches = eligible.filter(
        item => item.matched
    ).length;

    const mismatches = verified.filter(
        item => item.comparison === "Mismatch"
    ).length;

    const reviewCount = verified.filter(
        item => item.comparison === "Needs Review"
    ).length;

    const accuracy = eligible.length
        ? Math.round((matches / eligible.length) * 100)
        : 0;

    // RUN INDEPENDENT AI VERIFICATION

    
    const statusStyle = status => {

        if (status === "Match") {
            return "bg-emerald-50 text-emerald-700 border-emerald-200";
        }

        if (status === "Mismatch") {
            return "bg-rose-50 text-rose-700 border-rose-200";
        }

        return "bg-amber-50 text-amber-700 border-amber-200";
    };

    return (

        <div className="space-y-6">

            {/* HERO SECTION */}

            <div className="relative overflow-hidden rounded-3xl
                bg-gradient-to-r from-slate-950 via-blue-900 to-blue-700 p-7 md:p-8 text-white shadow-xl">

                <div className="absolute -right-12 -top-20
                    h-64 w-64 rounded-full bg-violet-500/20 blur-3xl" />

                <div className="relative flex flex-col md:flex-row
                    md:items-center md:justify-between gap-5">

                    <div className="max-w-2xl">

                        <div className="inline-flex items-center gap-2
                            rounded-full border border-white/20
                            bg-white/10 px-3 py-1 text-xs
                            font-semibold text-violet-100">

                            <Sparkles size={14} />

                            INDEPENDENT AI AUDIT

                        </div>

                        <h2 className="text-2xl font-bold mt-4">
                            Customer Intent Verification
                        </h2>

                        <p className="mt-2 text-sm md:text-base
                            leading-6 text-indigo-100/80">

                            Independently predict customer intent
                            from call notes and verify whether the
                            sales representative recorded it correctly.

                        </p>

                    </div>

                    <div className="rounded-2xl border border-white/15
                        bg-white/10 p-5 min-w-44 backdrop-blur">

                        <div className="flex items-center gap-2
                            text-indigo-100 text-sm">

                            <Target size={16} />

                            Intent accuracy

                        </div>

                        <div className="mt-2 text-4xl font-bold">
                            {accuracy}%
                        </div>

                        <div className="mt-1 text-xs text-indigo-100/70">
                            {eligible.length} verified calls
                        </div>

                    </div>

                </div>

                {/* KPI CARDS */}

                <div className="relative mt-7 grid grid-cols-1
                    sm:grid-cols-3 gap-3">

                    <div className="rounded-xl border border-white/10
                        bg-white/10 p-4">

                        <p className="text-xs text-indigo-100/70">
                            Correct matches
                        </p>

                        <p className="mt-1 text-3xl font-bold">
                            {matches}
                        </p>

                    </div>

                    <div className="rounded-xl border border-white/10
                        bg-white/10 p-4">

                        <p className="text-xs text-indigo-100/70">
                            Mismatches
                        </p>

                        <p className="mt-1 text-3xl font-bold">
                            {mismatches}
                        </p>

                    </div>

                    <div className="rounded-xl border border-white/10
                        bg-white/10 p-4">

                        <p className="text-xs text-indigo-100/70">
                            Needs review
                        </p>

                        <p className="mt-1 text-3xl font-bold">
                            {reviewCount}
                        </p>

                    </div>

                </div>

            </div>

            {/* EXPLANATION CARDS */}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">

                <div className="lg:col-span-2 rounded-2xl
                    border border-slate-200 bg-white p-5 shadow-sm">

                    <div className="flex justify-between items-center">

                        <div>
                            <h3 className="text-lg font-bold text-slate-900">
                                How AI verification works
                            </h3>

                            <p className="mt-1 text-xs text-slate-500">
                                Two independent intent records are compared.
                            </p>
                        </div>

                        <ShieldCheck
                            className="text-indigo-600"
                            size={26}
                        />

                    </div>

                    <div className="mt-5 grid grid-cols-1 sm:grid-cols-3 gap-3">

                        <div className="rounded-xl bg-indigo-50 p-4">

                            <p className="text-xs font-bold text-indigo-700">
                                STEP 01
                            </p>

                            <p className="mt-2 text-sm font-semibold">
                                Customer conversation
                            </p>

                            <p className="mt-1 text-xs leading-5 text-slate-500">
                                AI independently predicts overall customer intent.
                            </p>

                        </div>

                        <div className="rounded-xl bg-slate-50 p-4">

                            <p className="text-xs font-bold text-slate-600">
                                STEP 02
                            </p>

                            <p className="mt-2 text-sm font-semibold">
                                Representative entry
                            </p>

                            <p className="mt-1 text-xs leading-5 text-slate-500">
                                Uses the outcome saved from the Customers table.
                            </p>

                        </div>

                        <div className="rounded-xl bg-emerald-50 p-4">

                            <p className="text-xs font-bold text-emerald-700">
                                STEP 03
                            </p>

                            <p className="mt-2 text-sm font-semibold">
                                AI comparison
                            </p>

                            <p className="mt-1 text-xs leading-5 text-slate-500">
                                Identifies correct entries and mismatches.
                            </p>

                        </div>

                    </div>

                </div>

                {/* INTENT CATEGORIES */}

                <div className="rounded-2xl border border-slate-200
                    bg-white p-5 shadow-sm">

                    <h3 className="text-lg font-bold text-slate-900">
                        Intent categories
                    </h3>

                    <p className="mt-1 text-xs text-slate-500">
                        Overall customer intent only
                    </p>

                    <div className="mt-4 space-y-3 text-sm">

                        {[
                            "Interested",
                            "Not Interested",
                            "Callback Requested",
                            "Sale",
                            "No Answer",
                            "Insufficient Information"
                        ].map(label => (

                            <div key={label}
                                className="flex items-center gap-2">

                                <span className="h-2 w-2 rounded-full
                                    bg-indigo-500" />

                                <span className="text-slate-700">
                                    {label}
                                </span>

                            </div>

                        ))}

                    </div>

                </div>

            </div>

            {/* CALL VERIFICATION QUEUE */}

            <div className="rounded-2xl border border-slate-200
                bg-white shadow-sm overflow-hidden">

                <div className="flex flex-col sm:flex-row
                    sm:items-center sm:justify-between gap-3
                    border-b border-slate-100 p-5">

                    <div>

                        <h3 className="text-lg font-bold text-slate-900">
                            Call Verification Queue
                        </h3>

                        <p className="mt-1 text-xs text-slate-500">

                            {isManager
                                ? "All sales representatives' calls"
                                : "Your saved calls"
                            }

                            {" · "}

                            {visibleLogs.length} calls

                        </p>

                    </div>

                    <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => {
                            setLogs(getData("crm_call_logs"));
                            setResults(getData("crm_intent_verifications"));
                        }}
                        className="rounded-xl border border-slate-200 px-3 py-2 text-sm font-medium text-slate-600 hover:bg-slate-50"
                    >
                        Refresh
                    </button>
                    <select
                        value={filter}
                        onChange={e => setFilter(e.target.value)}
                        className="rounded-xl border border-slate-200
                            bg-white px-3 py-2 text-sm outline-none">

                        {[
                            "All",
                            "Interested",
                            "Not Interested",
                            "Callback Requested",
                            "Sale",
                            "No Answer"
                        ].map(value => (

                            <option key={value} value={value}>
                                {value === "All"
                                    ? "All outcomes"
                                    : value}
                            </option>

                        ))}

                    </select>
                    </div>

                </div>

                {error && (

                    <div className="mx-5 mt-4 rounded-xl
                        border border-rose-200 bg-rose-50
                        px-4 py-3 text-sm text-rose-700">

                        {error}

                    </div>

                )}

                {visibleLogs.length === 0 ? (

                    <div className="p-12 text-center">

                        <div className="mx-auto flex h-14 w-14
                            items-center justify-center rounded-2xl
                            bg-indigo-50 text-indigo-600">

                            <ClipboardCheck size={26} />

                        </div>

                        <h4 className="text-base font-semibold text-slate-900 mt-4">
                            No saved calls to verify
                        </h4>

                        <p className="mt-1 text-sm text-slate-500">
                            Save calls with conversation notes from
                            the Customers table first.
                        </p>

                    </div>

                ) : (

                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left min-w-[1000px]">
                            <thead className="bg-slate-50 text-slate-500">
                                <tr>
                                    <th className="p-3">Customer</th>
                                    <th className="p-3">Date &amp; Time</th>
                                    <th className="p-3">Rep</th>
                                    <th className="p-3">Rep Outcome</th>
                                    <th className="p-3">AI Prediction</th>
                                    <th className="p-3">Confidence</th>
                                    <th className="p-3">Result</th>
                                    <th className="p-3">Call Notes</th>
                                </tr>
                            </thead>

                            <tbody>
                                {visibleLogs.map(log => {
                                    const result = resultById[String(log.id)];

                                    return (
                                        <tr
                                            key={log.id}
                                            className="border-t border-slate-100 hover:bg-slate-50/70"
                                        >
                                            <td className="p-3 font-semibold text-slate-900">
                                                {log.customerName || log.customerId || "Customer"}
                                            </td>

                                            <td className="p-3 whitespace-nowrap text-slate-600">
                                                {new Date(log.date).toLocaleString()}
                                            </td>

                                            <td className="p-3 text-slate-600">
                                                {log.salesId || "—"}
                                            </td>

                                            <td className="p-3">
                                                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                                                    {log.outcome}
                                                </span>
                                            </td>

                                            <td className="p-3 font-medium text-slate-800">
                                                {result ? result.predictedIntent : "—"}
                                            </td>

                                            <td className="p-3 text-slate-600">
                                               {result ? <ConfidenceBadge value={result.confidence} /> : "—"}
                                            </td>

                                            <td className="p-3">
                                                {result ? (
                                                    <span className={`rounded-full border px-2.5 py-1 text-xs font-semibold ${statusStyle(result.comparison)}`}>
                                                        {result.comparison}
                                                    </span>
                                                ) : (
                                                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600">
                                                        {log.verificationStatus || "Not Verified"}
                                                    </span>
                                                )}
                                            </td>

                                            <td className="p-3">
                                                <button
                                                    type="button"
                                                    onClick={() => { setShowNotes(false); setViewLog(log); }}
                                                    className="brand-gradient text-white px-3 py-1.5 rounded-lg text-xs font-semibold"
                                                >
                                                    <Eye size={14} className="inline mr-1" />
                                                    View
                                                </button>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>

                )}

                <div className="border-t border-slate-100
                    bg-slate-50 px-5 py-3 text-xs
                    text-slate-500">

                    Accuracy = correct matches divided by
                    AI-verifiable calls. Insufficient information
                    is excluded from the accuracy score.

                </div>

            </div>


            {/* CALL NOTES POPUP */}
            {viewLog && (() => {
                const viewResult = resultById[String(viewLog.id)];

                return (
                    <div
                        className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4"
                        onClick={() => setViewLog(null)}
                    >
                        <div
                            className="bg-white rounded-2xl w-full max-w-2xl max-h-[85vh] flex flex-col shadow-xl"
                            onClick={e => e.stopPropagation()}
                        >
                            <div className="flex items-start justify-between gap-4 border-b border-slate-100 p-5">
                                <div>
                                    <h3 className="text-xl font-bold text-slate-900">
                                        Call Notes
                                    </h3>

                                    <p className="mt-1 text-sm text-slate-500">
                                        {viewLog.customerName || viewLog.customerId || "Customer"}
                                        {" · "}
                                        {new Date(viewLog.date).toLocaleString()}
                                        {" · Rep: "}
                                        {viewLog.salesId || "—"}
                                    </p>
                                </div>

                                <button
                                    type="button"
                                    onClick={() => setViewLog(null)}
                                    className="text-slate-400 hover:text-slate-600 text-xl leading-none"
                                    aria-label="Close"
                                >
                                    ✕
                                </button>
                            </div>

                            <div className="p-5 overflow-y-auto space-y-5">

    {/* 1. AI ANALYSIS FIRST */}
    {viewResult ? (
        <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                AI analysis
            </p>

            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
                <table className="w-full text-sm text-left">
                    <tbody>
                        {[
                            ["AI predicted intent", (
    <span style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        {viewResult.predictedIntent}
        <ConfidenceBadge value={viewResult.confidence} />
    </span>
)],
                            ["Rep saved intent", viewResult.savedOutcome],
                            ["Result", viewResult.comparison],
                            ["Evidence", viewResult.evidence || "No evidence returned."],
                            ["Reason", viewResult.reason || "—"]
                        ].map(([label, value]) => (
                            <tr key={label} className="border-t border-slate-100 first:border-t-0 align-top">
                                <td className="p-3 w-44 text-slate-500">{label}</td>
                                <td className="p-3 font-medium text-slate-800">{value}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
        </div>
    ) : (
        <p className="text-sm text-slate-400">
            No AI analysis is available for this call yet.
        </p>
    )}

    {/* 2. CUSTOMER NOTES ONLY WHEN THE BUTTON IS CLICKED */}
    <div>
        <button
            type="button"
            onClick={() => setShowNotes(v => !v)}
            className="border border-blue-200 bg-blue-50 text-blue-700 px-4 py-2 rounded-lg text-sm font-semibold hover:bg-blue-100"
        >
            {showNotes ? "Hide customer notes" : "Show customer notes"}
        </button>

        {showNotes && (
            <div className="mt-3">
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">
                    Customer conversation
                </p>
                <FormattedCallNotes notes={viewLog.notes} evidence={viewResult?.evidence} intent={viewResult?.predictedIntent} />
            </div>
        )}
    </div>

</div>


                            <div className="border-t border-slate-100 p-4 text-right">
                                <button
                                    type="button"
                                    onClick={() => setViewLog(null)}
                                    className="border border-slate-300 text-slate-600 px-5 py-2 rounded-lg font-medium"
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    </div>
                );
            })()}
        </div>
    );
}

// ======================================
// AI SALES ASSISTANT
// ======================================


function AIAssistant({ customers }) {
    const [customerId, setCustomerId] = useState("");
    const [conversation, setConversation] = useState("");
    const [customerReply, setCustomerReply] = useState("");
    const [dialogue, setDialogue] = useState([]);
    const [insight, setInsight] = useState(null);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [started, setStarted] = useState(false);

    const selectedCustomer = customers.find(
        c => c.id === customerId
    );

    
function parseAIResponse(raw) {
    if (!raw || typeof raw !== "string") {
        throw new Error("Groq returned an empty response.");
    }

    let cleaned = raw
        .replace(/```json/gi, "")
        .replace(/```/g, "")
        .trim();

    // Extract the JSON object if Groq adds extra text
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");

    if (start === -1 || end === -1 || end < start) {
        console.error("Invalid Groq response:", raw);
        throw new Error("AI response does not contain valid JSON.");
    }

    cleaned = cleaned.substring(start, end + 1);

    let result;

    try {
        result = JSON.parse(cleaned);
    } catch (error) {
        console.error("JSON parsing failed:", raw);
        throw new Error("AI returned incorrectly formatted JSON.");
    }

    if (
        !result.suggestedLine ||
        !result.customerIntent ||
        !result.coachingTip
    ) {
        console.error("Missing fields in AI response:", result);
        throw new Error("AI response is missing required fields.");
    }

    return result;
}


    async function generateNextStep(isFirst = false) {
        if (!selectedCustomer) {
            setError("Please select a customer.");
            return;
        }

        if (isFirst && !conversation.trim()) {
            setError("Enter some customer information or conversation.");
            return;
        }

        if (!isFirst && !customerReply.trim()) {
            setError("Enter the customer's actual reply.");
            return;
        }

        setLoading(true);
        setError("");

        let updatedDialogue = [...dialogue];

        if (!isFirst) {
            updatedDialogue.push({
                role: "customer",
                text: customerReply.trim()
            });

            setDialogue(updatedDialogue);
            setCustomerReply("");
        }

        const history = [
            `Initial conversation context: ${conversation}`,
            ...updatedDialogue.map(item =>
                `${item.role === "sales"
                    ? "Sales Representative"
                    : item.role === "customer"
                        ? "Customer"
                        : "AI Suggested Sales Dialogue"
                }: ${item.text}`
            )
        ].join("\n");

        try {
            const response = await API.post(
                "/ai/assistant",
                {
                    customer: selectedCustomer,
                    conversation: `
${isFirst
    ? "This is the beginning of the conversation. Suggest a suitable opening sentence."
    : "The customer has just replied. Suggest the next sentence for the sales representative."
}

${history}
                    `
                }
            );

            const result = parseAIResponse(
                response.data.answer
            );

            const newTurn = {
                role: "sales",
                text: result.suggestedLine
            };

            setDialogue(prev => [...prev, newTurn]);
            setInsight(result);
            setStarted(true);

        } catch (err) {
            setError(
                err.response?.data?.message ||
                "Unable to generate the next dialogue."
            );
        } finally {
            setLoading(false);
        }
    }

    function resetConversation() {
        setDialogue([]);
        setInsight(null);
        setCustomerReply("");
        setConversation("");
        setStarted(false);
        setError("");
    }

    
return (
    <div className="max-w-6xl mx-auto space-y-5 text-slate-800">

        {/* PAGE HEADER */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
                <div className="flex items-center gap-2">
                    <div className="w-10 h-10 rounded-xl brand-gradient flex items-center justify-center text-white">
                        <BrainCircuit size={22} />
                    </div>
                    <div>
                        <h2 className="text-2xl font-bold text-slate-900">
                            AI Sales Copilot
                        </h2>
                        <p className="text-sm text-slate-500">
                            Intelligent assistance for customer conversations
                        </p>
                    </div>
                </div>
            </div>

            <span className="text-xs font-medium text-slate-500 bg-white border border-slate-200 px-3 py-2 rounded-lg">
                <span className="inline-block w-2 h-2 bg-green-500 rounded-full mr-2" />
                Powered by Groq AI
            </span>
        </div>

        {/* CUSTOMER SELECTION */}
        <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
            <div className="flex items-center justify-between mb-4">
                <div>
                    <h3 className="text-lg font-bold text-slate-900">
                        Customer Selection
                    </h3>
                    <p className="text-xs text-slate-500 mt-1">
                        Choose a customer to begin the conversation
                    </p>
                </div>
            </div>

            <select
                value={customerId}
                disabled={started || loading}
                onChange={e => {
                    setCustomerId(e.target.value);
                    resetConversation();
                }}
                className="w-full sm:max-w-md border border-slate-300 bg-white rounded-lg px-4 py-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            >
                <option value="">Choose customer</option>
                {customers.map(customer => (
                    <option key={customer.id} value={customer.id}>
                        {customer.name}
                    </option>
                ))}
            </select>

            {selectedCustomer && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-4">
                    <div className="bg-slate-50 border border-slate-100 rounded-lg p-3">
                        <p className="text-xs text-slate-500 mb-1">
                            Selected Customer
                        </p>
                        <p className="font-semibold text-sm text-slate-900">
                            {selectedCustomer.name}
                        </p>
                    </div>

                    <div className="bg-slate-50 border border-slate-100 rounded-lg p-3">
                        <p className="text-xs text-slate-500 mb-1">
                            Propensity Score
                        </p>
                        <p className="font-semibold text-sm text-blue-700">
                            {selectedCustomer.propensity ?? "—"}%
                        </p>
                    </div>
                </div>
            )}
        </div>

        {/* INITIAL CONTEXT */}
        {!started && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 shadow-sm">
                <h3 className="text-lg font-bold text-slate-900">
                    Conversation Context
                </h3>
                <p className="text-sm text-slate-500 mt-1 mb-4">
                    Describe the customer's requirement or current enquiry.
                </p>

                <textarea
                    value={conversation}
                    onChange={e => setConversation(e.target.value)}
                    placeholder="Example: Customer is interested in a gold loan and wants to understand the interest rate."
                    className="w-full border border-slate-300 rounded-lg p-4 min-h-28 text-sm outline-none resize-y focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                />

                <button
                    onClick={() => generateNextStep(true)}
                    disabled={loading || !customerId || !conversation.trim()}
                    className="mt-4 px-6 py-3 rounded-lg brand-gradient text-white text-sm font-semibold transition disabled:opacity-50"
                >
                    {loading ? "Preparing conversation..." : "Start Conversation →"}
                </button>
            </div>
        )}

        {/* LIVE CONVERSATION */}
        {started && (
            <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden">

                {/* CHAT HEADER */}
                <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                        <h3 className="text-lg font-bold text-slate-900">
                            Live Conversation Coach
                        </h3>
                        <p className="text-xs text-slate-500 mt-1">
                            Customer: {selectedCustomer?.name}
                        </p>
                    </div>

                    <button
                        onClick={resetConversation}
                        className="text-sm font-medium text-slate-500 hover:text-red-600 transition"
                    >
                        ↻ Restart conversation
                    </button>
                </div>

                {/* CHAT HISTORY */}
                <div className="p-5 sm:p-6 space-y-5 max-h-[480px] overflow-y-auto bg-slate-50/60">

                    {dialogue.map((item, index) => (
                        <div
                            key={index}
                            className={`flex ${
                                item.role === "customer"
                                    ? "justify-start"
                                    : "justify-end"
                            }`}
                        >
                            <div className={`w-full max-w-xl rounded-xl p-4 border ${
                                item.role === "customer"
                                    ? "bg-white border-slate-200"
                                    : "bg-blue-50 border-blue-100"
                            }`}>
                                <div className="flex items-center gap-2 mb-2">
                                    <span className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold ${
                                        item.role === "customer"
                                            ? "bg-slate-200 text-slate-700"
                                            : "brand-gradient text-white"
                                    }`}>
                                        {item.role === "customer" ? "C" : "AI"}
                                    </span>

                                    <span className="text-xs font-semibold text-slate-600">
                                        {item.role === "customer"
                                            ? "CUSTOMER"
                                            : "AI SUGGESTED SALES DIALOGUE"}
                                    </span>
                                </div>

                                <p className="text-sm leading-7 text-slate-800">
                                    {item.text}
                                </p>

                                {item.role === "sales" && (
                                    <button
                                        onClick={() =>
                                            navigator.clipboard?.writeText(item.text)
                                        }
                                        className="mt-3 text-xs font-medium text-blue-700 hover:text-blue-900"
                                    >
                                        Copy sentence
                                    </button>
                                )}
                            </div>
                        </div>
                    ))}

                    {loading && (
                        <div className="flex items-center gap-3 text-sm text-blue-700">
                            <div className="w-4 h-4 border-2 border-blue-600 border-t-transparent rounded-full animate-spin" />
                            AI is preparing your next response...
                        </div>
                    )}
                </div>

                {/* COACHING TIP */}
                {insight && (
                    <div className="mx-5 my-4 rounded-lg border border-amber-200 bg-amber-50 p-4">
                        <div className="flex items-center gap-2 mb-2">
                            <span className="text-amber-700 font-semibold text-sm">
                                AI Coaching Insight
                            </span>
                        </div>

                        <p className="text-sm leading-6 text-slate-700">
                            {insight.coachingTip}
                        </p>

                        <div className="mt-3 pt-3 border-t border-amber-200">
                            <p className="text-xs text-slate-600">
                                <strong>Customer insight:</strong> {insight.customerIntent}
                            </p>
                        </div>
                    </div>
                )}

                {/* CUSTOMER REPLY */}
                <div className="border-t border-slate-200 p-5 sm:p-6 bg-white">
                    <label className="block text-sm font-semibold text-slate-800 mb-2">
                        Customer's Response
                    </label>

                    <textarea
                        value={customerReply}
                        onChange={e => setCustomerReply(e.target.value)}
                        placeholder="Type what the customer said..."
                        className="w-full min-h-24 resize-y border border-slate-300 rounded-lg p-4 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                    />

                    <div className="flex justify-end mt-3">
                        <button
                            onClick={() => generateNextStep(false)}
                            disabled={loading || !customerReply.trim()}
                            className="w-full sm:w-auto px-7 py-3 brand-gradient text-white rounded-lg text-sm font-semibold transition disabled:opacity-50"
                        >
                            {loading ? "Generating..." : "Get Next AI Response →"}
                        </button>
                    </div>
                </div>
            </div>
        )}

        {/* ERROR */}
        {error && (
            <div className="bg-red-50 border border-red-200 text-red-700 p-4 rounded-lg text-sm">
                {error}
            </div>
        )}

        {/* EMPTY STATE */}
        {!started && (
            <div className="bg-white border border-dashed border-slate-300 rounded-xl p-8 text-center">
                <div className="w-12 h-12 mx-auto rounded-full bg-blue-50 flex items-center justify-center text-blue-600 mb-3">
                    <BrainCircuit size={24} />
                </div>

                <h3 className="text-lg font-bold text-slate-900">
                    Your AI conversation coach is ready
                </h3>

                <p className="text-sm text-slate-500 mt-2">
                    Select a customer and start a conversation to receive
                    intelligent sales suggestions.
                </p>
            </div>
        )}

    </div>
);
}



// ======================================
// AI HISTORY (copied from first App.jsx)
// ======================================

// Reads the AI reply saved with each history record
function parseAnalysis(answer) {
    let data = {};

    if (answer && typeof answer === "object") {
        data = answer;
    } else {
        const text = String(answer || "");
        try {
            data = JSON.parse(
                text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1)
            );
        } catch {
            data = {};
        }
    }

    // Splits "Label - text" into its two parts
    const split = (value, labels) => {
        const match = String(value || "")
            .trim()
            .match(new RegExp(`^(${labels.join("|")})\\b[\\s:.\\-–—]*([\\s\\S]*)$`, "i"));

        if (!match) return ["", ""];

        const label = labels.find(l => l.toLowerCase() === match[1].toLowerCase());
        return [label, match[2].trim()];
    };

    const [intent, summary] = split(data.customerIntent, ["Not Interested", "Interested", "Unclear"]);
    const [sentiment, repFeedback] = split(data.coachingTip, ["Positive", "Neutral", "Negative"]);

    return {
        intent,
        summary,
        sentiment,
        repFeedback,
        keySentence: String(data.suggestedLine || "").trim().replace(/^["“]+|["”]+$/g, "")
    };
}

// Highlights the key sentence inside the call notes
function HighlightedNotes({ text, sentence }) {
    const notes = String(text || "No conversation saved.");
    const start = sentence ? notes.toLowerCase().indexOf(sentence.toLowerCase()) : -1;

    if (start === -1) return notes;

    const end = start + sentence.length;

    return (
        <>
            {notes.slice(0, start)}
            <mark className="rounded bg-yellow-200 px-1 font-semibold text-slate-900">
                {notes.slice(start, end)}
            </mark>
            {notes.slice(end)}
        </>
    );
}

function AIHistoryPage() {
    const [history, setHistory] = useState([]);
    const [search, setSearch] = useState("");
    const [expandedId, setExpandedId] = useState(null);

    useEffect(() => {
        const loadHistory = () => {
            try {
                const saved = JSON.parse(
                    localStorage.getItem("crescendo_ai_history") || "[]"
                );
                setHistory(saved);
            } catch (error) {
                console.error("Unable to load AI history:", error);
                setHistory([]);
            }
        };

        loadHistory();
    }, []);

    const filteredHistory = history.filter((item) => {
        const customer = (item.customer || "").toLowerCase();
        const representative = (
            item.salesRepresentative || ""
        ).toLowerCase();

        return (
            customer.includes(search.toLowerCase()) ||
            representative.includes(search.toLowerCase())
        );
    });

    const formatDate = (date) => {
        if (!date) return "Date unavailable";

        const parsedDate = new Date(date);

        return isNaN(parsedDate.getTime())
            ? date
            : parsedDate.toLocaleString();
    };

    const getInitials = (name = "Customer") =>
        name
            .split(" ")
            .map((word) => word[0])
            .slice(0, 2)
            .join("")
            .toUpperCase();

    const getPropensityColor = (score) => {
        const value = Number(score);

        if (value >= 80) return "bg-emerald-100 text-emerald-700";
        if (value >= 60) return "bg-blue-100 text-blue-700";
        if (value >= 40) return "bg-amber-100 text-amber-700";

        return "bg-rose-100 text-rose-700";
    };

    return (
        <div className="ai-history-page space-y-6">

            <style>{`
                @keyframes historyFadeIn {
                    from {
                        opacity: 0;
                        transform: translateY(18px);
                    }
                    to {
                        opacity: 1;
                        transform: translateY(0);
                    }
                }

                @keyframes detailSlide {
                    from {
                        opacity: 0;
                        transform: translateY(-10px);
                    }
                    to {
                        opacity: 1;
                        transform: translateY(0);
                    }
                }

                @keyframes iconPulse {
                    0%, 100% {
                        transform: scale(1);
                    }
                    50% {
                        transform: scale(1.08);
                    }
                }

                .history-card {
                    animation: historyFadeIn 0.45s ease both;
                    transition: transform 0.25s ease,
                                box-shadow 0.25s ease,
                                border-color 0.25s ease;
                }

                .history-card:hover {
                    transform: translateY(-5px);
                    box-shadow: 0 16px 35px rgba(30, 41, 59, 0.10);
                    border-color: #8DB4FF;
                }

                .history-icon {
                    transition: transform 0.3s ease;
                }

                .history-card:hover .history-icon {
                    animation: iconPulse 0.7s ease;
                }

                .history-details {
                    animation: detailSlide 0.35s ease both;
                }

                .history-search:focus {
                    outline: none;
                    border-color: #1D5FE8;
                    box-shadow: 0 0 0 4px rgba(29, 95, 232, 0.12);
                }

                .recommendation-item {
                    transition: transform 0.2s ease,
                                box-shadow 0.2s ease;
                }

                .recommendation-item:hover {
                    transform: translateX(4px);
                    box-shadow: 0 5px 15px rgba(15, 23, 42, 0.06);
                }
            `}</style>

            {/* HEADER */}
            <div className="relative overflow-hidden rounded-2xl bg-gradient-to-r from-slate-950 via-blue-900 to-blue-700 p-7 text-white shadow-lg">
                <div className="absolute -right-10 -top-16 h-48 w-48 rounded-full bg-white opacity-5" />
                <div className="absolute -bottom-20 right-36 h-48 w-48 rounded-full bg-indigo-300 opacity-10" />

                <div className="relative z-10">
                    <div className="mb-3 flex items-center gap-3">
                        <div className="history-icon flex h-12 w-12 items-center justify-center rounded-xl bg-white/15 text-2xl">
                            🧠
                        </div>
                        <div>
                            <h2 className="text-2xl font-bold">
                                AI Conversation History
                            </h2>
                            <p className="mt-1 text-sm text-indigo-100">
                                Review saved customer conversations and AI insights
                            </p>
                        </div>
                    </div>

                    <div className="mt-6 flex flex-wrap gap-3">
                        <div className="rounded-xl border border-white/15 bg-white/10 px-5 py-3 backdrop-blur">
                            <p className="text-xs text-indigo-100">
                                Total Analyses
                            </p>
                            <p className="mt-1 text-2xl font-bold">
                                {history.length}
                            </p>
                        </div>

                        <div className="rounded-xl border border-white/15 bg-white/10 px-5 py-3 backdrop-blur">
                            <p className="text-xs text-indigo-100">
                                Customers
                            </p>
                            <p className="mt-1 text-2xl font-bold">
                                {new Set(history.map(item => item.customer)).size}
                            </p>
                        </div>
                    </div>
                </div>
            </div>

            {/* SEARCH */}
            <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-lg text-slate-400">
                    🔍
                </span>
                <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search customer or sales representative..."
                    className="history-search w-full rounded-xl border border-slate-200 bg-white py-3.5 pl-12 pr-4 text-sm text-slate-700 transition"
                />
            </div>

            {/* HISTORY TABLE */}
            {filteredHistory.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-14 text-center">
                    <div className="mb-3 text-4xl">📂</div>
                    <h3 className="text-lg font-bold text-slate-900">
                        No conversations found
                    </h3>
                    <p className="mt-1 text-sm text-slate-400">
                        Saved customer conversations will appear here.
                    </p>
                </div>
            ) : (
                <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left min-w-[760px]">
                            <thead className="bg-slate-50 text-slate-500">
                                <tr>
                                    <th className="p-3">Customer</th>
                                    <th className="p-3">Sales Representative</th>
                                    <th className="p-3">Date &amp; Time</th>
                                    <th className="p-3">Propensity</th>
                                    <th className="p-3">Details</th>
                                </tr>
                            </thead>

                            <tbody>
                                {filteredHistory.map((item, index) => {
                                    const isExpanded = expandedId === item.id;
                                    const analysis = parseAnalysis(item.answer);

                                    return (
                                        <Fragment key={item.id || index}>
                                            <tr className="border-t border-slate-100 hover:bg-slate-50/70">
                                                <td className="p-3">
                                                    <div className="flex items-center gap-3">
                                                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full brand-gradient text-xs font-bold text-white">
                                                            {getInitials(item.customer)}
                                                        </div>
                                                        <span className="font-semibold text-slate-900">
                                                            {item.customer || "Unknown Customer"}
                                                        </span>
                                                    </div>
                                                </td>

                                                <td className="p-3 text-slate-600">
                                                    {item.salesRepresentative || "Sales Representative"}
                                                </td>

                                                <td className="p-3 whitespace-nowrap text-slate-600">
                                                    {formatDate(item.date)}
                                                </td>

                                                <td className="p-3">
                                                    <span className={`rounded-full px-3 py-1 text-xs font-bold ${getPropensityColor(item.propensity)}`}>
                                                        {item.propensity ?? "N/A"}%
                                                    </span>
                                                </td>

                                                <td className="p-3">
                                                    <button
                                                        onClick={() =>
                                                            setExpandedId(
                                                                isExpanded ? null : item.id
                                                            )
                                                        }
                                                        className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition ${
                                                            isExpanded
                                                                ? "bg-slate-100 text-slate-700 hover:bg-slate-200"
                                                                : "brand-gradient text-white"
                                                        }`}
                                                    >
                                                        {isExpanded ? "Close ↑" : "View →"}
                                                    </button>
                                                </td>
                                            </tr>

                                            {isExpanded && (
                                                <tr className="border-t border-slate-100 bg-slate-50">
                                                    <td colSpan={5} className="p-5">
                                                        <div className="history-details space-y-5">

                                                            <div>
                                                                <h4 className="mb-2 text-sm font-semibold text-slate-900">
                                                                    Customer Conversation
                                                                </h4>

                                                                <div className="rounded-xl border border-slate-200 bg-white p-4">
                                                                    <p className="whitespace-pre-wrap text-sm leading-7 text-slate-600">
                                                                        <HighlightedNotes text={item.conversation} sentence={analysis.keySentence} />
                                                                    </p>
                                                                </div>
                                                            </div>

                                                            <div className="grid gap-4 md:grid-cols-2">
                                                                {[
                                                                    ["Customer Interest", analysis.intent],
                                                                    ["Call Sentiment", analysis.sentiment],
                                                                    ["Summary", analysis.summary],
                                                                    ["Sales Rep Feedback", analysis.repFeedback]
                                                                ].map(([label, value]) => (
                                                                    <div key={label} className="rounded-xl border border-slate-200 bg-white p-4">
                                                                        <h4 className="mb-2 text-xs font-bold uppercase tracking-wide text-blue-600">
                                                                            {label}
                                                                        </h4>
                                                                        <p
                                                                            className={`text-sm leading-6 ${
                                                                                value === "Interested" || value === "Positive"
                                                                                    ? "font-bold text-emerald-700"
                                                                                    : value === "Not Interested" || value === "Negative"
                                                                                    ? "font-bold text-rose-700"
                                                                                    : "text-slate-700"
                                                                            }`}
                                                                        >
                                                                            {value || "Not available"}
                                                                        </p>
                                                                    </div>
                                                                ))}
                                                            </div>

                                                        </div>
                                                    </td>
                                                </tr>
                                            )}
                                        </Fragment>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}


// ======================================
// AI ASSISTANT 2 (copied from first App.jsx)
// ======================================

function AIAssistant2({ customers, user }) {
    const [customerId, setCustomerId] = useState("");
    const [conversation, setConversation] = useState("");
    const [answer, setAnswer] = useState("");
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [savedMessage, setSavedMessage] = useState("");

    async function askAI(e) {
        e.preventDefault();

        const customer = customers.find(
            c => c.id === customerId
        );

        if (!customer) {
            setError("Select a customer first.");
            return;
        }

        setLoading(true);
        setError("");
        setAnswer("");

        try {
            const response = await API.post(
                "/ai/assistant",
                {
                    customer,
                    conversation: `
Analyse the call notes below for a sales manager. Fill the fields like this:
- "customerIntent": start with "Interested" or "Not Interested" (use "Unclear" only if there is no evidence), then " - " and a short summary of the call.
- "suggestedLine": copy, word for word, the ONE sentence from the call notes that best shows this intent. Do not write a new sentence.
- "coachingTip": start with "Positive", "Neutral" or "Negative" (how the call went), then " - " and feedback on how the sales representative handled it.

Call notes:
${conversation}
`
                }
            );

          
const generatedAnswer = response.data.answer;

// Get the existing saved history
const oldHistory = JSON.parse(
    localStorage.getItem("crescendo_ai_history") || "[]"
);

// Create a new history record
const newRecord = {
    id: Date.now(),
    date: new Date().toISOString(),
    customer: customer.name,
    customerId: customer.id,
    propensity: customer.propensity,
    conversation: conversation,
    answer: generatedAnswer,
    salesRepresentative: user?.name || "Sales Representative"
};

// Save the new record
oldHistory.unshift(newRecord);

localStorage.setItem(
    "crescendo_ai_history",
    JSON.stringify(oldHistory)
);

// Display generated result
setAnswer(generatedAnswer);

// Show successful save message
setSavedMessage("Conversation saved successfully!");


        } catch (err) {
            setError(
                err.response?.data?.message ||
                "Unable to get AI response."
            );
        } finally {
            setLoading(false);
        }
    }

    const selectedCustomer = customers.find(
        c => c.id === customerId
    );

    return (
        <div className="space-y-6">

            {/* HEADER */}
            <div className="bg-gradient-to-r from-slate-950 via-blue-900 to-blue-700 rounded-3xl p-7 text-white shadow-lg">
                <div className="flex items-center gap-4">
                    <div className="bg-white/20 p-4 rounded-2xl">
                        <BrainCircuit size={34} />
                    </div>

                    <div>
                        <h2 className="text-2xl font-bold">
                            AI Sales Assistant
                        </h2>
                        <p className="text-blue-100 text-sm mt-1">
                            Smart customer conversation analysis and sales recommendations
                        </p>
                    </div>
                </div>

                <div className="mt-5 inline-flex items-center gap-2 bg-white/15 px-4 py-2 rounded-full text-sm">
                    <span className="w-2 h-2 bg-green-400 rounded-full"></span>
                    Powered by Groq AI
                </div>
            </div>

            {/* INPUT CARDS */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">

                {/* CUSTOMER CARD */}
                <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200">
                    <div className="flex items-center gap-3 mb-5">
                        <div className="bg-blue-100 text-blue-700 p-3 rounded-xl">
                            <BrainCircuit size={22} />
                        </div>

                        <div>
                            <h3 className="text-lg font-bold text-slate-900">
                                Customer Details
                            </h3>
                            <p className="text-xs text-slate-500">
                                Choose a customer to analyze
                            </p>
                        </div>
                    </div>

                    <label className="block text-sm font-semibold text-slate-700 mb-2">
                        Select Customer
                    </label>

                    <select
                        required
                        value={customerId}
                        onChange={e => {
                            setCustomerId(e.target.value);
                            setAnswer("");
                            setError("");
                        }}
                        className="w-full border border-slate-200 rounded-xl p-3 outline-none focus:ring-2 focus:ring-blue-500"
                    >
                        <option value="">
                            Choose customer
                        </option>

                        {customers.map(c => (
                            <option key={c.id} value={c.id}>
                                {c.name} - {c.propensity}% propensity
                            </option>
                        ))}
                    </select>

                    {selectedCustomer && (
                        <div className="mt-5 bg-blue-50 rounded-xl p-4 space-y-3">
                            <div>
                                <p className="text-xs text-slate-500">
                                    Customer Name
                                </p>
                                <p className="font-semibold text-slate-800">
                                    {selectedCustomer.name}
                                </p>
                            </div>

                            <div className="grid grid-cols-1 gap-3">
                                <div>
                                    <p className="text-xs text-slate-500">
                                        Propensity
                                    </p>
                                    <p className="font-bold text-blue-700">
                                        {selectedCustomer.propensity ?? "—"}%
                                    </p>
                                </div>
                            </div>
                        </div>
                    )}
                </div>

                {/* CONVERSATION CARD */}
                <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200">
                    <div className="flex items-center gap-3 mb-5">
                        <div className="bg-purple-100 text-purple-700 p-3 rounded-xl">
                            <BrainCircuit size={22} />
                        </div>

                        <div>
                            <h3 className="text-lg font-bold text-slate-900">
                                Conversation Analysis
                            </h3>
                            <p className="text-xs text-slate-500">
                                Enter the customer's conversation
                            </p>
                        </div>
                    </div>

                    <label className="block text-sm font-semibold text-slate-700 mb-2">
                        Customer Conversation
                    </label>

                    <textarea
                        required
                        value={conversation}
                        onChange={e => setConversation(e.target.value)}
                        placeholder="Example: Customer is interested in a personal loan but wants to know more about the interest rate..."
                        className="w-full border border-slate-200 rounded-xl p-4 min-h-40 resize-y outline-none focus:ring-2 focus:ring-blue-500 text-sm"
                    />

                    <p className="text-xs text-slate-400 mt-2">
                        Enter the actual conversation to receive relevant suggestions.
                    </p>
                </div>

            </div>

            {/* GENERATE BUTTON */}
            <div className="flex justify-center">
                <button
                    type="button"
                    onClick={askAI}
                    disabled={loading || !customerId || !conversation.trim()}
                    className="brand-gradient text-white font-semibold px-10 py-4 rounded-xl shadow-lg disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                >
                    {loading
                        ? "Analyzing Conversation..."
                        : "Generate AI Suggestions"}
                </button>
            </div>
{savedMessage && (
    <div className="bg-green-50 border border-green-200 text-green-700
        rounded-xl p-4 text-center font-semibold shadow-sm">
        <CheckCircle size={20} className="inline mr-2" />
        {savedMessage}
    </div>
)}
            {/* ERROR CARD */}
            {error && (
                <div className="bg-red-50 border border-red-200 text-red-700 rounded-2xl p-5">
                    <p className="font-semibold">
                        Unable to generate recommendations
                    </p>
                    <p className="text-sm mt-1">{error}</p>
                </div>
            )}

            {/* LOADING CARD */}
            {loading && (
                <div className="bg-white border border-blue-100 rounded-2xl p-8 text-center shadow-sm">
                    <div className="animate-spin w-9 h-9 border-4 border-blue-200 border-t-blue-600 rounded-full mx-auto mb-4"></div>
                    <h3 className="text-lg font-bold text-slate-900">
                        AI is analyzing the conversation
                    </h3>
                    <p className="text-sm text-slate-500 mt-2">
                        Preparing customer-specific sales recommendations...
                    </p>
                </div>
            )}

            
            
        </div>
    );
}


// ======================================
// PERFORMANCE
// ======================================

function PerformancePanel({ customers, user }) {
    const [period, setPeriod] = useState("30");
    const [refreshKey, setRefreshKey] = useState(0);
    const [notesLog, setNotesLog] = useState(null);

    // Read the latest CRM activity whenever this page opens.
    const allLogs = getData("crm_call_logs");
    const allFollowups = getData("crm_followups");

    const isManager = user.role === "Manager";

    const logs = isManager
        ? allLogs
        : allLogs.filter(log => log.salesId === user.id);

    const followups = isManager
        ? allFollowups
        : allFollowups.filter(item => item.salesId === user.id);

    const now = new Date();

    const cutoff = new Date();
    if (period !== "all") {
        cutoff.setDate(
            cutoff.getDate() - Number(period)
        );
    } else {
        cutoff.setFullYear(cutoff.getFullYear() - 10);
    }

    const filteredLogs = logs.filter(log => {
        const date = new Date(log.date);
        return !Number.isNaN(date.getTime()) && date >= cutoff;
    });

    const filteredFollowups = followups.filter(item => {
        const date = new Date(
            item.createdAt || item.dueAt
        );

        return (
            !Number.isNaN(date.getTime()) &&
            date >= cutoff
        );
    });

    const convertedCustomers = customers.filter(
        customer => customer.lastCallOutcome === "Sale"
    );

    const totalCustomers = customers.length;
    const totalConversions = convertedCustomers.length;

    const conversionRate = totalCustomers
        ? (totalConversions / totalCustomers) * 100
        : 0;

    const totalCalls = filteredLogs.length;

    const completedFollowups = filteredFollowups.filter(
        item => item.status === "Completed"
    ).length;

    const pendingFollowups = filteredFollowups.filter(
                item => item.status !== "Completed" && item.status !== "Closed"
    ).length;

    const overdueFollowups = filteredFollowups.filter(item => {
        return (
            item.status !== "Completed" &&
            item.status !== "Closed" &&
            item.dueAt &&
            new Date(item.dueAt) < now
        );
    }).length;

    const followupCompletionRate = filteredFollowups.length
        ? (
            completedFollowups /
            filteredFollowups.length
        ) * 100
        : 0;

    // ----------------------------------
    // CALL TREND DATA
    // ----------------------------------

    const trendDays = period === "7" ? 7 : 30;

    const trendData = Array.from(
        { length: trendDays },
        (_, index) => {
            const date = new Date();
            date.setDate(
                date.getDate() - (trendDays - index - 1)
            );

            const dateKey = date.toLocaleDateString("en-CA");

            const dayLogs = filteredLogs.filter(log => {
                const logDate = new Date(log.date);

                return (
                    !Number.isNaN(logDate.getTime()) &&
                    logDate.toLocaleDateString("en-CA") === dateKey
                );
            });

            return {
                day: date.toLocaleDateString("en-IN", {
                    day: "2-digit",
                    month: "short"
                }),
                calls: dayLogs.length,
                conversions: dayLogs.filter(
                    log => log.outcome === "Sale"
                ).length
            };
        }
    );

    // ----------------------------------
    // CALL OUTCOME DATA
    // ----------------------------------

    const outcomeNames = [
        "Sale",
        "Interested",
        "Callback Requested",
        "No Answer",
        "Not Interested"
    ];

    const outcomeColors = OUTCOME_COLORS;

    const outcomeData = outcomeNames.map(name => ({
        name,
        value: filteredLogs.filter(
            log => log.outcome === name
        ).length
    }));

    // ----------------------------------
    // CUSTOMER STATUS DATA
    // ----------------------------------

    // Customers grouped by the outcome of their latest call.
    const statusNames = CALL_OUTCOMES;

    const statusColors = [
        CHART_COLORS.success,   // Sale
        CHART_COLORS.primary,   // Interested
        CHART_COLORS.info,      // Callback Requested
        CHART_COLORS.warning,   // No Answer
        CHART_COLORS.danger,    // Not Interested
        CHART_COLORS.neutral    // Not Called
    ];

    const statusData = statusNames.map(name => ({
        name,
        value: countByOutcome(customers, name)
    })).filter(item => item.value > 0);

    // ----------------------------------
    // TEAM PERFORMANCE DATA
    // ----------------------------------

    const representativeIds = [
        ...new Set([
            ...customers.map(c => c.assignedTo),
            ...filteredLogs.map(log => log.salesId)
        ])
    ].filter(Boolean);

    const teamData = representativeIds.map(id => {
        const repCustomers = customers.filter(
            customer => customer.assignedTo === id
        );

        const repConversions = repCustomers.filter(
            customer => customer.lastCallOutcome === "Sale"
        ).length;

        const repCalls = filteredLogs.filter(
            log => log.salesId === id
        ).length;

        const repSales = filteredLogs.filter(
            log =>
                log.salesId === id &&
                log.outcome === "Sale"
        ).length;

        const rate = repCustomers.length
            ? (repConversions / repCustomers.length) * 100
            : 0;

        return {
            name:
                id === "S001"
                    ? "Representative 1"
                    : id === "S002"
                    ? "Representative 2"
                    : id,
            customers: repCustomers.length,
            calls: repCalls,
            conversions: repConversions,
            sales: repSales,
            rate: Number(rate.toFixed(1))
        };
    }).sort((a, b) => b.conversions - a.conversions);

    // ----------------------------------
    // RECENT CALL ACTIVITY
    // ----------------------------------

    const recentCalls = [...filteredLogs]
        .sort(
            (a, b) =>
                new Date(b.date) - new Date(a.date)
        )
        .slice(0, 6);
            // Propensity score of the customer a call log belongs to
    function getPropensity(log) {
        const customer = customers.find(
            c => String(c.id) === String(log.customerId)
        ) || customers.find(
            c => c.name === log.customerName
        );

        const score = Number(customer?.propensity);
        return Number.isFinite(score) ? score : null;
    }

    function propensityBadge(score) {
        if (score === null) return "bg-slate-100 text-slate-700";
        if (score >= 75) return "bg-green-100 text-green-700";
        if (score >= 50) return "bg-yellow-100 text-yellow-700";
        return "bg-red-100 text-red-700";
    }

    function formatDate(value) {
        if (!value) return "—";

        const date = new Date(value);

        if (Number.isNaN(date.getTime())) {
            return "—";
        }

        return date.toLocaleString("en-IN", {
            day: "2-digit",
            month: "short",
            year: "numeric",
            hour: "2-digit",
            minute: "2-digit"
        });
    }

    function refreshDashboard() {
        setRefreshKey(value => value + 1);
    }

    return (
        <div
            key={refreshKey}
            className="space-y-7"
        >

            {/* HEADER */}

            <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">

                <div>
                    <h2 className="text-2xl font-bold text-slate-900">
                        {isManager
                            ? "Team Performance Analytics"
                            : "My Performance Analytics"}
                    </h2>

                    <p className="text-slate-500 mt-1">
                        Monitor sales activity, conversions and follow-up efficiency.
                    </p>
                </div>

                <div className="flex gap-3">

                    <select
                        value={period}
                        onChange={e => setPeriod(e.target.value)}
                        className="border border-slate-200 rounded-xl px-4 py-2 bg-white text-sm"
                    >
                        <option value="7">Last 7 days</option>
                        <option value="30">Last 30 days</option>
                        <option value="all">All time</option>
                    </select>

                    <button
                        onClick={refreshDashboard}
                        className="brand-gradient text-white px-4 py-2 rounded-xl text-sm font-semibold"
                    >
                        Refresh
                    </button>

                </div>

            </div>

            {/* KPI CARDS */}

            <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-5">

                <div className="brand-gradient text-white p-6 rounded-2xl shadow-lg">
                    <div className="flex justify-between">
                        <p className="text-blue-100 text-sm">
                            Assigned Customers
                        </p>
                        <span className="bg-white/15 text-white p-2.5 rounded-xl"><Users size={20} /></span>
                    </div>

                    <h2 className="text-3xl font-bold mt-4">
                        {totalCustomers}
                    </h2>

                    <p className="text-blue-100 text-xs mt-2">
                        Total customer portfolio
                    </p>
                </div>

                <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm">
                    <div className="flex justify-between">
                        <p className="text-slate-500 text-sm">
                            Calls Recorded
                        </p>
                        <span className="bg-blue-50 text-blue-600 p-2.5 rounded-xl"><Phone size={20} /></span>
                    </div>

                    <h2 className="text-3xl font-bold text-slate-900 mt-4">
                        {totalCalls}
                    </h2>

                    <p className="text-slate-400 text-xs mt-2">
                        During selected period
                    </p>
                </div>

                <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm">
                    <div className="flex justify-between">
                        <p className="text-slate-500 text-sm">
                            Converted Customers
                        </p>
                        <span className="bg-blue-50 text-blue-600 p-2.5 rounded-xl"><Target size={20} /></span>
                    </div>

                    <h2 className="text-3xl font-bold text-green-600 mt-4">
                        {totalConversions}
                    </h2>

                    <p className="text-slate-400 text-xs mt-2">
                        Overall customer conversions
                    </p>
                </div>

                <div className="bg-white border border-slate-200 p-6 rounded-2xl shadow-sm">
                    <div className="flex justify-between">
                        <p className="text-slate-500 text-sm">
                            Conversion Rate
                        </p>
                        <span className="bg-blue-50 text-blue-600 p-2.5 rounded-xl"><BarChart3 size={20} /></span>
                    </div>

                    <h2 className="text-3xl font-bold text-blue-600 mt-4">
                        {conversionRate.toFixed(1)}%
                    </h2>

                    <p className="text-slate-400 text-xs mt-2">
                        Converted customers / assigned customers
                    </p>
                </div>

            </div>

            {/* SECONDARY KPI CARDS */}

            <div className="grid sm:grid-cols-3 gap-5">

                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                    <p className="text-sm text-slate-500">
                        Completed Follow-ups
                    </p>

                    <h3 className="text-3xl font-bold text-green-600 mt-2">
                        {completedFollowups}
                    </h3>

                    <p className="text-xs text-slate-400 mt-1">
                        {followupCompletionRate.toFixed(1)}% completion rate
                    </p>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                    <p className="text-sm text-slate-500">
                        Pending Follow-ups
                    </p>

                    <h3 className="text-3xl font-bold text-blue-600 mt-2">
                        {pendingFollowups}
                    </h3>

                    <p className="text-xs text-slate-400 mt-1">
                        Awaiting completion
                    </p>
                </div>

                <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
                    <p className="text-sm text-slate-500">
                        Overdue Follow-ups
                    </p>

                    <h3 className="text-3xl font-bold text-red-600 mt-2">
                        {overdueFollowups}
                    </h3>

                    <p className="text-xs text-slate-400 mt-1">
                        Past their scheduled date
                    </p>
                </div>

            </div>

            {/* CALL ACTIVITY CHART */}

            <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200">

                <div className="mb-6">
                    <h3 className="text-lg font-bold text-slate-900">
                        Sales Activity Trend
                    </h3>

                    <p className="text-sm text-slate-500">
                        Calls and successful sales over time
                    </p>
                </div>

                <div className="h-80">

                    <ResponsiveContainer width="100%" height="100%">
                        <AreaChart data={trendData}>

                            <defs>
                                <linearGradient
                                    id="callsGradient"
                                    x1="0"
                                    y1="0"
                                    x2="0"
                                    y2="1"
                                >
                                    <stop
                                        offset="5%"
                                        stopColor={CHART_COLORS.primary}
                                        stopOpacity={0.3}
                                    />
                                    <stop
                                        offset="95%"
                                        stopColor={CHART_COLORS.primary}
                                        stopOpacity={0}
                                    />
                                </linearGradient>

                                <linearGradient
                                    id="salesGradient"
                                    x1="0"
                                    y1="0"
                                    x2="0"
                                    y2="1"
                                >
                                    <stop
                                        offset="5%"
                                        stopColor={CHART_COLORS.success}
                                        stopOpacity={0.3}
                                    />
                                    <stop
                                        offset="95%"
                                        stopColor={CHART_COLORS.success}
                                        stopOpacity={0}
                                    />
                                </linearGradient>
                            </defs>

                            <CartesianGrid {...GRID_PROPS} />

                            <XAxis dataKey="day" {...X_AXIS_PROPS} />

                            <YAxis {...Y_AXIS_PROPS} />

                            <Tooltip {...TOOLTIP_PROPS} />

                            <Legend {...LEGEND_PROPS} />

                            <Area
                                type="monotone"
                                dataKey="calls"
                                name="Calls"
                                stroke={CHART_COLORS.primary}
                                fill="url(#callsGradient)"
                                strokeWidth={LINE_WIDTH}
                            />

                            <Area
                                type="monotone"
                                dataKey="conversions"
                                name="Sales"
                                stroke={CHART_COLORS.success}
                                fill="url(#salesGradient)"
                                strokeWidth={LINE_WIDTH}
                            />

                        </AreaChart>
                    </ResponsiveContainer>

                </div>

            </div>

            {/* OUTCOME AND CUSTOMER STATUS */}

            <div className="grid xl:grid-cols-2 gap-6">

                <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200">

                    <h3 className="text-lg font-bold text-slate-900">
                        Call Outcome Distribution
                    </h3>

                    <p className="text-sm text-slate-500 mb-4">
                        Breakdown of recorded call results
                    </p>

                    <div className="h-72">

                        <ResponsiveContainer width="100%" height="100%">
                            <PieChart>

                                <Pie
                                    data={outcomeData.filter(
                                        item => item.value > 0
                                    )}
                                    dataKey="value"
                                    nameKey="name"
                                    cx="50%"
                                    cy="50%"
                                    outerRadius={95}
                                    innerRadius={55}
                                    paddingAngle={3}
                                    {...PIE_PROPS}
                                >
                                    {outcomeData.map((entry, index) => (
                                        <Cell
                                            key={entry.name}
                                            fill={outcomeColors[index]}
                                        />
                                    ))}
                                </Pie>

                                <Tooltip {...TOOLTIP_PROPS} />
                                <Legend {...LEGEND_PROPS} />

                            </PieChart>
                        </ResponsiveContainer>

                    </div>

                    {totalCalls === 0 && (
                        <p className="text-center text-slate-400 text-sm">
                            No call activity recorded for this period.
                        </p>
                    )}

                </div>

                <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200">

                    <h3 className="text-lg font-bold text-slate-900">
                        Customer Call Outcome Overview
                    </h3>

                    <p className="text-sm text-slate-500 mb-4">
                        Customers grouped by the outcome of their latest call
                    </p>

                    <div className="h-72">

                        <ResponsiveContainer width="100%" height="100%">
                            <PieChart>

                                <Pie
                                    data={statusData}
                                    dataKey="value"
                                    nameKey="name"
                                    cx="50%"
                                    cy="50%"
                                    outerRadius={100}
                                    innerRadius={55}
                                    paddingAngle={3}
                                    {...PIE_PROPS}
                                >
                                    {statusData.map(item => {
                                        const index = statusNames.indexOf(
                                            item.name
                                        );

                                        return (
                                            <Cell
                                                key={item.name}
                                                fill={statusColors[index]}
                                            />
                                        );
                                    })}
                                </Pie>

                                <Tooltip {...TOOLTIP_PROPS} />
                                <Legend {...LEGEND_PROPS} />

                            </PieChart>
                        </ResponsiveContainer>

                    </div>

                    {totalCustomers === 0 && (
                        <p className="text-center text-slate-400 text-sm">
                            No customers available.
                        </p>
                    )}

                </div>

            </div>

            {/* TEAM PERFORMANCE */}

            {isManager && (

                <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200">

                    <h3 className="text-lg font-bold text-slate-900">
                        Sales Representative Comparison
                    </h3>

                    <p className="text-sm text-slate-500 mb-6">
                        Compare calls, conversions and assigned customers
                    </p>

                    <div className="h-80">

                        <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={teamData}>

                                <CartesianGrid {...GRID_PROPS} />

                                <XAxis dataKey="name" {...X_AXIS_PROPS} />

                                <YAxis {...Y_AXIS_PROPS} />

                                <Tooltip {...TOOLTIP_PROPS} />

                                <Legend {...LEGEND_PROPS} />

                                <Bar
                                    dataKey="calls"
                                    name="Calls"
                                    fill={CHART_COLORS.primary}
                                    radius={BAR_RADIUS}
                                />

                                <Bar
                                    dataKey="conversions"
                                    name="Conversions"
                                    fill={CHART_COLORS.success}
                                    radius={BAR_RADIUS}
                                />

                                <Bar
                                    dataKey="customers"
                                    name="Customers"
                                    fill={CHART_COLORS.info}
                                    radius={BAR_RADIUS}
                                />

                            </BarChart>
                        </ResponsiveContainer>

                    </div>

                    <div className="overflow-x-auto mt-6">

                        <table className="w-full text-sm text-left">

                            <thead className="bg-slate-50 text-slate-500">
                                <tr>
                                    <th className="p-3">Representative</th>
                                    <th className="p-3">Customers</th>
                                    <th className="p-3">Calls</th>
                                    <th className="p-3">Conversions</th>
                                    <th className="p-3">Conversion Rate</th>
                                </tr>
                            </thead>

                            <tbody>
                                {teamData.map(rep => (
                                    <tr
                                        key={rep.name}
                                        className="border-b"
                                    >
                                        <td className="p-3 font-semibold">
                                            {rep.name}
                                        </td>

                                        <td className="p-3">
                                            {rep.customers}
                                        </td>

                                        <td className="p-3">
                                            {rep.calls}
                                        </td>

                                        <td className="p-3 text-green-600 font-semibold">
                                            {rep.conversions}
                                        </td>

                                        <td className="p-3">
                                            {rep.rate}%
                                        </td>
                                    </tr>
                                ))}
                            </tbody>

                        </table>

                        {teamData.length === 0 && (
                            <p className="text-center text-slate-400 py-6">
                                No representative activity available.
                            </p>
                        )}

                    </div>

                </div>

            )}

            {/* RECENT CALL HISTORY */}

            <div className="bg-white rounded-2xl p-6 shadow-sm border border-slate-200">

                <div className="flex justify-between items-center mb-5">
                    <div>
                        <h3 className="text-lg font-bold text-slate-900">
                            Recent Call Activity
                        </h3>

                        <p className="text-sm text-slate-500">
                            Latest recorded customer interactions
                        </p>
                    </div>

                    <span className="text-xs bg-blue-50 text-blue-700 px-3 py-2 rounded-full">
                        {recentCalls.length} records
                    </span>
                </div>

                <div className="overflow-x-auto">

                    <table className="w-full text-sm text-left min-w-[600px]">

                        <thead className="bg-slate-50 text-slate-500">
                            <tr>
                                <th className="p-3">Customer</th>
                                <th className="p-3">Outcome</th>
                                <th className="p-3">Propensity Score</th>
                                <th className="p-3">Date</th>
                                <th className="p-3">Notes</th>
                            </tr>
                        </thead>

                        <tbody>

                            {recentCalls.map((log, index) => (
                                <tr
                                    key={log.id || index}
                                    className="border-b"
                                >

                                    <td className="p-3 font-semibold">
                                        {log.customerName || "Customer"}
                                    </td>

                                    <td className="p-3">
                                        <span className={`px-3 py-1 rounded-full text-xs font-semibold ${
                                            log.outcome === "Sale"
                                                ? "bg-green-100 text-green-700"
                                                : log.outcome === "Interested"
                                                ? "bg-blue-100 text-blue-700"
                                                : log.outcome === "No Answer"
                                                ? "bg-yellow-100 text-yellow-700"
                                                : "bg-slate-100 text-slate-700"
                                        }`}>
                                            {log.outcome || "Not recorded"}
                                        </span>
                                    </td>

                                    <td className="p-3">
    <span className={`px-3 py-1 rounded-full text-xs font-semibold ${propensityBadge(getPropensity(log))}`}>
        {getPropensity(log) === null
            ? "—"
            : `${getPropensity(log)}%`}
    </span>
</td>

<td className="p-3 text-slate-500">
    {formatDate(log.date)}
</td>

<td className="p-3">
    <button
        onClick={() => setNotesLog(log)}
        className="brand-gradient px-4 py-2 rounded-lg text-xs font-semibold"
    >
        View Notes
    </button>
</td>
</tr>
))}

                        </tbody>

                    </table>

                    {recentCalls.length === 0 && (
                        <p className="text-center text-slate-400 py-8">
                            No calls have been recorded during this period.
                        </p>
                    )}

                </div>

            </div>

            {/* PERFORMANCE SUMMARY */}

            <div className="bg-slate-950 text-white rounded-2xl p-6">

                <h3 className="text-lg font-bold text-white-900 mb-4">
                    Performance Summary
                </h3>

                <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-5">

                    <div>
                        <p className="text-slate-400 text-sm">
                            Conversion Rate
                        </p>
                        <p className="text-2xl font-bold mt-2">
                            {conversionRate.toFixed(1)}%
                        </p>
                    </div>

                    <div>
                        <p className="text-slate-400 text-sm">
                            Follow-up Completion
                        </p>
                        <p className="text-2xl font-bold mt-2">
                            {followupCompletionRate.toFixed(1)}%
                        </p>
                    </div>

                    <div>
                        <p className="text-slate-400 text-sm">
                            Calls in Selected Period
                        </p>
                        <p className="text-2xl font-bold mt-2">
                            {totalCalls}
                        </p>
                    </div>

                    <div>
                        <p className="text-slate-400 text-sm">
                            Outstanding Follow-ups
                        </p>
                        <p className="text-2xl font-bold mt-2">
                            {pendingFollowups}
                        </p>
                    </div>

                </div>

            </div>
            {/* PASTE THE POPUP HERE */}
                        {/* VIEW NOTES POPUP */}

            {notesLog && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 cb-fade-in"
                    onClick={() => setNotesLog(null)}
                >
                    <div
                        className="bg-white rounded-2xl card-shadow w-full max-w-lg overflow-hidden cb-pop"
                        onClick={e => e.stopPropagation()}
                    >
                        <div className="px-6 py-4 brand-gradient text-white flex items-center justify-between gap-3">
                            <h3 className="text-lg font-bold text-white">
                                Call Notes
                            </h3>

                            <button
                                onClick={() => setNotesLog(null)}
                                className="text-white text-2xl leading-none"
                            >
                                ×
                            </button>
                        </div>

                        <div className="p-6 space-y-4">

                            <div className="grid grid-cols-2 gap-4">
                                <div>
                                    <p className="text-xs text-slate-500">Customer</p>
                                    <p className="text-sm font-semibold text-slate-900">
                                        {notesLog.customerName || "Customer"}
                                    </p>
                                </div>

                                <div>
                                    <p className="text-xs text-slate-500">Propensity Score</p>
                                    <span className={`inline-block mt-1 px-3 py-1 rounded-full text-xs font-semibold ${propensityBadge(getPropensity(notesLog))}`}>
                                        {getPropensity(notesLog) === null
                                            ? "—"
                                            : `${getPropensity(notesLog)}%`}
                                    </span>
                                </div>

                                <div>
                                    <p className="text-xs text-slate-500">Outcome</p>
                                    <p className="text-sm font-semibold text-slate-900">
                                        {notesLog.outcome || "Not recorded"}
                                    </p>
                                </div>

                                <div>
                                    <p className="text-xs text-slate-500">Date</p>
                                    <p className="text-sm font-semibold text-slate-900">
                                        {formatDate(notesLog.date)}
                                    </p>
                                </div>
                            </div>

                            <div>
                                <p className="text-xs text-slate-500 mb-2">Notes</p>
                                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-sm text-slate-700 whitespace-pre-wrap max-h-72 overflow-y-auto">
                                    {notesLog.notes || "No notes were recorded for this call."}
                                </div>
                            </div>

                            <button
                                onClick={() => setNotesLog(null)}
                                className="brand-gradient w-full px-4 py-3 rounded-xl font-medium"
                            >
                                Close
                            </button>

                        </div>
                    </div>
                </div>
            )}

        </div>
    );
}


// ======================================
// MANAGER INSIGHTS
// ======================================

function InsightsPanel({ customers }) {
    const total = customers.length;

    const high = customers.filter(
        c => Number(c.propensity) >= 75
    );

    const medium = customers.filter(
        c => Number(c.propensity) >= 50 &&
             Number(c.propensity) < 75
    );

    const low = customers.filter(
        c => Number(c.propensity) < 50
    );

    // All counts below use the outcome of each customer's latest call.
    const onHold = customers.filter(
        c => c.lastCallOutcome === "No Answer"
    );

    const interested = customers.filter(
        c => c.lastCallOutcome === "Interested"
    );

    const followUps = customers.filter(
        c => c.lastCallOutcome === "Callback Requested"
    );

    const assigned = customers.filter(
        c => c.assignedTo
    );

    const conversionRate = total > 0
        ? Math.round((interested.length / total) * 100)
        : 0;

    const averagePropensity = total > 0
        ? Math.round(
            customers.reduce(
                (sum, c) => sum + Number(c.propensity || 0),
                0
            ) / total
        )
        : 0;

    const tierData = [
        { name: "High", customers: high.length, fill: CHART_COLORS.success },
        { name: "Medium", customers: medium.length, fill: CHART_COLORS.warning },
        { name: "Low", customers: low.length, fill: CHART_COLORS.danger }
    ];

    const statusData = CALL_OUTCOMES.map(name => ({
        name,
        count: countByOutcome(customers, name)
    }));

    const priorityCustomers = [...customers]
        .sort((a, b) =>
            Number(b.propensity || 0) - Number(a.propensity || 0)
        )
        .slice(0, 5);

    return (
        <div className="space-y-6">

            {/* HEADER */}
            <div>
                <h2 className="text-2xl font-bold text-slate-900">
                    Manager Insights
                </h2>
                <p className="text-slate-500 mt-1">
                    Customer propensity and sales performance overview
                </p>
            </div>

            {/* KPI CARDS */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">

                <div className="bg-white p-5 rounded-2xl card-shadow">
                    <p className="text-sm text-slate-500">Total Customers</p>
                    <h3 className="text-3xl font-bold mt-2">{total}</h3>
                    <p className="text-xs text-slate-400 mt-2">
                        Customers in the system
                    </p>
                </div>

                <div className="bg-white p-5 rounded-2xl card-shadow">
                    <p className="text-sm text-slate-500">High Propensity</p>
                    <h3 className="text-3xl font-bold text-green-600 mt-2">
                        {high.length}
                    </h3>
                    <p className="text-xs text-slate-400 mt-2">
                        Score 75% and above
                    </p>
                </div>

                <div className="bg-white p-5 rounded-2xl card-shadow">
                    <p className="text-sm text-slate-500">No Answer Customers</p>
                    <h3 className="text-3xl font-bold text-red-600 mt-2">
                        {onHold.length}
                    </h3>
                    <p className="text-xs text-slate-400 mt-2">
                        Need further attention
                    </p>
                </div>

                <div className="bg-white p-5 rounded-2xl card-shadow">
                    <p className="text-sm text-slate-500">Average Propensity</p>
                    <h3 className="text-3xl font-bold text-blue-600 mt-2">
                        {averagePropensity}%
                    </h3>
                    <p className="text-xs text-slate-400 mt-2">
                        Average customer score
                    </p>
                </div>

            </div>

            {/* SECONDARY METRICS */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">

                <div className="bg-white p-5 rounded-2xl card-shadow">
                    <p className="text-slate-500 text-sm">Interested Customers</p>
                    <h3 className="text-3xl font-bold text-green-600 mt-2">
                        {interested.length}
                    </h3>
                </div>

                <div className="bg-white p-5 rounded-2xl card-shadow">
                    <p className="text-slate-500 text-sm">Callback Requested</p>
                    <h3 className="text-3xl font-bold text-amber-600 mt-2">
                        {followUps.length}
                    </h3>
                </div>

                <div className="bg-white p-5 rounded-2xl card-shadow">
                    <p className="text-slate-500 text-sm">Assigned Customers</p>
                    <h3 className="text-3xl font-bold text-blue-600 mt-2">
                        {assigned.length}
                    </h3>
                </div>

            </div>

            {/* CHARTS */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">

                {/* PROPENSITY DISTRIBUTION */}
                <div className="bg-white p-6 rounded-2xl card-shadow">
                    <h3 className="text-lg font-bold text-white mb-4">
                        Propensity Distribution
                    </h3>

                    {total > 0 ? (
                        <ResponsiveContainer width="100%" height={280}>
                            <PieChart>
                                <Pie
                                    data={tierData}
                                    dataKey="customers"
                                    nameKey="name"
                                    cx="50%"
                                    cy="50%"
                                    outerRadius={90}
                                    {...PIE_PROPS}
                                >
                                    {tierData.map((entry, index) => (
                                        <Cell
                                            key={index}
                                            fill={entry.fill}
                                        />
                                    ))}
                                </Pie>
                                <Tooltip {...TOOLTIP_PROPS} />
                                <Legend {...LEGEND_PROPS} />
                            </PieChart>
                        </ResponsiveContainer>
                    ) : (
                        <p className="text-center text-slate-400 py-20">
                            No customer data available
                        </p>
                    )}
                </div>

                {/* CUSTOMER STATUS */}
                <div className="bg-white p-6 rounded-2xl card-shadow">
                    <h3 className="text-lg font-bold text-slate-900 mb-4">
                        Customer Call Outcome Overview
                    </h3>

                    {total > 0 ? (
                        <ResponsiveContainer width="100%" height={280}>
                            <BarChart data={statusData}>
                                <CartesianGrid {...GRID_PROPS} />
                                <XAxis dataKey="name" {...X_AXIS_PROPS} />
                                <YAxis {...Y_AXIS_PROPS} />
                                <Tooltip {...TOOLTIP_PROPS} />
                                <Bar
                                    dataKey="count"
                                    fill={CHART_COLORS.primary}
                                    radius={BAR_RADIUS}
                                />
                            </BarChart>
                        </ResponsiveContainer>
                    ) : (
                        <p className="text-center text-slate-400 py-20">
                            No customer data available
                        </p>
                    )}
                </div>

            </div>

            {/* CONVERSION OVERVIEW */}
            <div className="bg-white p-6 rounded-2xl card-shadow">
                <h3 className="text-lg font-bold text-slate-900 mb-4">
                    Customer Conversion Overview
                </h3>

                <div className="flex justify-between text-sm mb-2">
                    <span className="text-slate-500">
                        Interested customers
                    </span>
                    <span className="font-bold">
                        {conversionRate}%
                    </span>
                </div>

                <div className="w-full bg-slate-100 rounded-full h-3">
                    <div
                        className="bg-green-500 h-3 rounded-full"
                        style={{ width: `${conversionRate}%` }}
                    />
                </div>

                <p className="text-xs text-slate-400 mt-2">
                    Based on customers whose latest call outcome is Interested.
                </p>
            </div>

            {/* TOP PRIORITY CUSTOMERS */}
            <div className="bg-white p-6 rounded-2xl card-shadow overflow-x-auto">
                <h3 className="text-lg font-bold text-slate-900 mb-4">
                    Top Priority Customers
                </h3>

                <table className="w-full text-sm text-left min-w-[550px]">
                    <thead className="bg-slate-50 text-slate-500">
                        <tr>
                            <th className="p-3">Customer Name</th>
                            <th className="p-3">Propensity Score</th>
                            <th className="p-3">Last Call Outcome</th>
                            <th className="p-3">Assigned To</th>
                        </tr>
                    </thead>

                    <tbody>
                        {priorityCustomers.map(customer => (
                            <tr key={customer.id} className="border-b">
                                <td className="p-3 font-medium">
                                    {customer.name}
                                </td>
                                <td className="p-3">
                                    <span className={`px-3 py-1 rounded-full ${
                                        Number(customer.propensity) >= 75
                                            ? "bg-green-100 text-green-700"
                                            : Number(customer.propensity) >= 50
                                            ? "bg-yellow-100 text-yellow-700"
                                            : "bg-red-100 text-red-700"
                                    }`}>
                                        {customer.propensity}%
                                    </span>
                                </td>

                                <td className="p-3">
                                    {outcomeOf(customer)}
                                </td>

                                <td className="p-3">
                                    {customer.assignedTo || "Not Assigned"}
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>

                {total === 0 && (
                    <p className="text-center text-slate-400 py-6">
                        No customers available.
                    </p>
                )}
            </div>

        </div>
    );
}

// ======================================
// PIPELINE REQUESTS
// ======================================
function PipelinePanel({ user }) {
    const [description, setDescription] = useState("");
    const [message, setMessage] = useState("");

    function submit(e) {
        e.preventDefault();

        const items = getData("crm_pipelines");

        items.push({
            id: Date.now(),
            description: description.trim(),
            requestedBy: user.id,
            requestedByName: user.name,
            createdAt: new Date().toISOString(),
            status: "Pending"
        });

        saveData("crm_pipelines", items);

        setDescription("");
        setMessage("Pipeline request submitted to Super Admin.");
    }

    return (
        <form
            onSubmit={submit}
            className="bg-white p-7 rounded-2xl max-w-xl card-shadow"
        >
            <h2 className="text-2xl font-bold text-slate-900 mb-4">
                Pipeline Change Request
            </h2>

            <textarea
                required
                value={description}
                onChange={e => setDescription(e.target.value)}
                className="border p-3 rounded-lg w-full min-h-32"
                placeholder="Describe the proposed pipeline change..."
            />

            <button
                type="submit"
                className="brand-gradient text-white p-3 rounded-lg mt-4"
            >
                Submit to Super Admin
            </button>

            {message && (
                <p className="mt-3 text-green-700">
                    {message}
                </p>
            )}
        </form>
    );
}
function PipelineApprovalPanel() {
    const [pipelines, setPipelines] = useState(
        () => getData("crm_pipelines")
    );

    function updateStatus(id, status) {
        const updated = pipelines.map(item =>
            item.id === id
                ? {
                    ...item,
                    status,
                    reviewedAt: new Date().toISOString()
                }
                : item
        );

        setPipelines(updated);
        saveData("crm_pipelines", updated);
    }

    return (
        <div className="bg-white rounded-2xl p-6 card-shadow">
            <h2 className="text-2xl font-bold text-slate-900 mb-5">
                Pipeline Approvals
            </h2>

            {pipelines.length === 0 ? (
                <p className="text-slate-500">
                    No pipeline requests have been submitted.
                </p>
            ) : (
                <div className="space-y-4">
                    {pipelines.map(item => (
                        <div
                            key={item.id}
                            className="border rounded-xl p-5"
                        >
                            <div className="flex flex-wrap justify-between gap-3">
                                <div>
                                    <h3 className="text-base font-semibold text-slate-900">
                                        Pipeline Change Request
                                    </h3>

                                    <p className="text-sm text-slate-500 mt-1">
                                        Requested by: {item.requestedByName || item.requestedBy || "Unknown"}
                                    </p>

                                    <p className="text-sm text-slate-500">
                                        Submitted: {
                                            item.createdAt
                                                ? new Date(item.createdAt).toLocaleString()
                                                : "Earlier request"
                                        }
                                    </p>
                                </div>

                                <span className={`px-3 py-1 rounded-full text-sm ${
                                    item.status === "Approved"
                                        ? "bg-green-100 text-green-700"
                                        : item.status === "Rejected"
                                            ? "bg-red-100 text-red-700"
                                            : "bg-yellow-100 text-yellow-700"
                                }`}>
                                    {item.status}
                                </span>
                            </div>

                            <p className="mt-4 whitespace-pre-wrap">
                                {item.description}
                            </p>

                            {item.status === "Pending" && (
                                <div className="flex gap-3 mt-5">
                                    <button
                                        onClick={() => updateStatus(item.id, "Approved")}
                                        className="bg-green-600 text-white px-4 py-2 rounded-lg"
                                    >
                                        Approve
                                    </button>

                                    <button
                                        onClick={() => updateStatus(item.id, "Rejected")}
                                        className="bg-red-600 text-white px-4 py-2 rounded-lg"
                                    >
                                        Reject
                                    </button>
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}
// ======================================
// USER MANAGEMENT
// ======================================

function UserPanel() {
    const demoUsers = [
        ["sales1@crm.com", "Sales"],
        ["sales2@crm.com", "Sales"],
        ["manager@crm.com", "Manager"],
        ["admin@crm.com", "Admin"],
        ["superadmin@crm.com", "Super Admin"]
    ];

    return (
        <div className="bg-white rounded-2xl p-6 card-shadow">
            <h2 className="text-2xl font-bold text-slate-900 mb-5">
                Demo User Accounts
            </h2>

            {demoUsers.map(([email, role]) => (
                <div
                    key={email}
                    className="flex justify-between border-b py-3"
                >
                    <span>{email}</span>

                    <span className="text-blue-600">
                        {role}
                    </span>
                </div>
            ))}

            <p className="text-xs text-slate-500 mt-4">
                User creation and account administration will be implemented through protected backend APIs.
            </p>
        </div>
    );
}

// ======================================
// APPLICATION ROUTING AND AUTHENTICATION
// ======================================

function AppContent() {
    const [user, setUser] = useState(null);
    const [checking, setChecking] = useState(true);

    const navigate = useNavigate();

    useEffect(() => {
        let mounted = true;

        async function verifySession() {
            const token = localStorage.getItem("crm_token");

            if (!token) {
                if (mounted) {
                    setChecking(false);
                }
                return;
            }

            try {
                const response = await API.get("/auth/me");

                const verifiedUser =
                    response.data.user || response.data;

                if (
                    !verifiedUser ||
                    !verifiedUser.id ||
                    !verifiedUser.role
                ) {
                    throw new Error("Invalid user session");
                }

                await loadFromDatabase();

                if (mounted) {
                    setUser(verifiedUser);

                    localStorage.setItem(
                        "crm_user",
                        JSON.stringify(verifiedUser)
                    );

                    initializeData();
                }

            } catch (error) {
                localStorage.removeItem("crm_token");
                localStorage.removeItem("crm_user");

                if (mounted) {
                    setUser(null);
                }
            } finally {
                if (mounted) {
                    setChecking(false);
                }
            }
        }

        verifySession();

        return () => {
            mounted = false;
        };
    }, []);

    function handleLogin(loggedInUser) {
        setUser(loggedInUser);
    }

    function logout() {
        localStorage.removeItem("crm_token");
        localStorage.removeItem("crm_user");

        setUser(null);

        navigate("/login", { replace: true });
    }

    if (checking) {
        return (
            <div className="min-h-screen flex items-center justify-center">
                Checking session...
            </div>
        );
    }

    return (
        <Routes>

            <Route
                path="/login"
                element={
                    user
                        ? <Navigate to="/dashboard" replace />
                        : <LoginPage onLogin={handleLogin} />
                }
            />

            <Route
                path="/dashboard"
                element={
                    user
                        ? (
                            <DashboardPage
                                user={user}
                                onLogout={logout}
                            />
                        )
                        : <Navigate to="/login" replace />
                }
            />

            <Route
                path="*"
                element={
                    <Navigate
                        to={user ? "/dashboard" : "/login"}
                        replace
                    />
                }
            />

        </Routes>
    );
}

// ======================================
// MAIN APP
// ======================================

export default function App() {
    return <AppContent />;
}