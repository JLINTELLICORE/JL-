
const express = require("express");
const csv = require("csvtojson");
const fs = require("fs");
const path = require("path");
const jwt = require("jsonwebtoken");
const { execFile } = require("child_process");
const { promisify } = require("util");

const router = express.Router();

const execFileAsync = promisify(execFile);

// ======================================
// FILE PATHS
// ======================================

const CSV_PATH = path.join(
    __dirname,
    "../data/Leads.csv"
);

const JSON_PATH = path.join(
    __dirname,
    "../data/kaggle_leads.json"
);

const ML_SCRIPT_PATH = path.join(
    __dirname,
    "../ml/train_model.py"
);

const MODEL_PATH = path.join(
    __dirname,
    "../ml/propensity_model.joblib"
);

// Python command.
// Windows uses "py"; Linux/Mac uses "python3".
// You can override this using PYTHON_CMD in backend/.env.
const PYTHON_COMMAND =
    process.env.PYTHON_CMD ||
    (process.platform === "win32" ? "py" : "python3");


// ======================================
// AUTHENTICATION AND ROLE VERIFICATION
// ======================================

function verifyAdminOrManager(req, res, next) {
    try {
        const authHeader = req.headers.authorization;

        if (
            !authHeader ||
            !authHeader.startsWith("Bearer ")
        ) {
            return res.status(401).json({
                success: false,
                message: "Authentication token missing"
            });
        }

        const token = authHeader.split(" ")[1];

        const decoded = jwt.verify(
            token,
            process.env.JWT_SECRET
        );

        const role =
            decoded.role ||
            decoded.user?.role;

        if (
            !["Admin", "Super Admin", "Manager"].includes(role)
        ) {
            return res.status(403).json({
                success: false,
                message: "You do not have permission to access Kaggle data"
            });
        }

        req.user = decoded;

        next();

    } catch (error) {
        return res.status(401).json({
            success: false,
            message: "Invalid or expired token"
        });
    }
}


// ======================================
// HELPER FUNCTIONS
// ======================================

function cleanValue(value) {
    if (
        value === undefined ||
        value === null
    ) {
        return null;
    }

    const cleaned = String(value).trim();

    if (
        cleaned === "" ||
        cleaned.toLowerCase() === "select"
    ) {
        return null;
    }

    return cleaned;
}


function numberValue(value) {
    const cleaned = cleanValue(value);

    if (cleaned === null) {
        return null;
    }

    const number = Number(cleaned);

    return Number.isFinite(number)
        ? number
        : null;
}


// ======================================
// MAP KAGGLE RECORDS TO CRM RECORDS
// ======================================

function mapLead(row) {
    const convertedValue = numberValue(
        row["Converted"]
    );

    return {
        id:
            cleanValue(row["Prospect ID"]) ||
            cleanValue(row["Lead Number"]),

        leadNumber: cleanValue(
            row["Lead Number"]
        ),

        origin: cleanValue(
            row["Lead Origin"]
        ),

        source: cleanValue(
            row["Lead Source"]
        ),

        country: cleanValue(
            row["Country"]
        ),

        city: cleanValue(
            row["City"]
        ),

        occupation: cleanValue(
            row["What is your current occupation"]
        ),

        specialization: cleanValue(
            row["Specialization"]
        ),

        totalVisits: numberValue(
            row["TotalVisits"]
        ),

        websiteTimeSeconds: numberValue(
            row["Total Time Spent on Website"]
        ),

        pageViewsPerVisit: numberValue(
            row["Page Views Per Visit"]
        ),

        lastActivity: cleanValue(
            row["Last Activity"]
        ),

        historicalConverted: convertedValue,

        historicalStatus:
            convertedValue === 1
                ? "Converted"
                : convertedValue === 0
                    ? "Not Converted"
                    : "Unknown",

        // The Kaggle dataset does not provide
        // real customer contact information.
        name: null,
        email: null,
        phone: null,

        // AI model will calculate these fields.
        propensityScore: null,
        propensityBand: null,
        propensityModelVersion: null,

        assignedTo: null,

        importedFrom: "Kaggle X Education Dataset"
    };
}


// ======================================
// HELPER: READ LEADS JSON
// ======================================

async function readLeads() {
    if (!fs.existsSync(JSON_PATH)) {
        throw new Error(
            "No Kaggle data imported yet. Import the dataset first."
        );
    }

    const fileData = await fs.promises.readFile(
        JSON_PATH,
        "utf8"
    );

    const leads = JSON.parse(fileData);

    if (!Array.isArray(leads)) {
        throw new Error(
            "Invalid Kaggle JSON file format."
        );
    }

    return leads;
}


// ======================================
// POST /api/kaggle/import
// IMPORT KAGGLE CSV DATA
// ======================================

router.post(
    "/import",
    verifyAdminOrManager,
    async (req, res) => {
        try {
            if (!fs.existsSync(CSV_PATH)) {
                return res.status(404).json({
                    success: false,
                    message: "Leads.csv not found inside backend/data"
                });
            }

            const rawData = await csv().fromFile(
                CSV_PATH
            );

            const leads = rawData
                .map(mapLead)
                .filter(lead => lead.id);

            // Remove duplicate IDs.
            const uniqueLeads = Array.from(
                new Map(
                    leads.map(lead => [
                        String(lead.id),
                        lead
                    ])
                ).values()
            );

            await fs.promises.mkdir(
                path.dirname(JSON_PATH),
                { recursive: true }
            );

            await fs.promises.writeFile(
                JSON_PATH,
                JSON.stringify(uniqueLeads, null, 2),
                "utf8"
            );

            return res.status(200).json({
                success: true,
                message: "Kaggle dataset imported successfully",
                totalRecords: uniqueLeads.length,
                preview: uniqueLeads.slice(0, 5)
            });

        } catch (error) {
            console.error(
                "Kaggle import error:",
                error
            );

            return res.status(500).json({
                success: false,
                message: "Dataset import failed",
                error: error.message
            });
        }
    }
);


// ======================================
// GET /api/kaggle/leads
// GET ALL IMPORTED LEADS
// ======================================

router.get(
    "/leads",
    verifyAdminOrManager,
    async (req, res) => {
        try {
            const leads = await readLeads();

            return res.json({
                success: true,
                totalRecords: leads.length,
                leads
            });

        } catch (error) {
            console.error(
                "Get Kaggle leads error:",
                error
            );

            return res.status(500).json({
                success: false,
                message: "Unable to read imported leads",
                error: error.message
            });
        }
    }
);


// ======================================
// GET /api/kaggle/stats
// KAGGLE DATASET STATISTICS
// ======================================

router.get(
    "/stats",
    verifyAdminOrManager,
    async (req, res) => {
        try {
            const leads = await readLeads();

            const converted = leads.filter(
                lead => lead.historicalConverted === 1
            ).length;

            const notConverted = leads.filter(
                lead => lead.historicalConverted === 0
            ).length;

            const total = leads.length;

            const conversionRate = total
                ? Number(
                    ((converted / total) * 100).toFixed(2)
                )
                : 0;

            return res.json({
                success: true,
                totalLeads: total,
                converted,
                notConverted,
                conversionRate
            });

        } catch (error) {
            console.error(
                "Kaggle stats error:",
                error
            );

            return res.status(500).json({
                success: false,
                message: "Unable to calculate dataset statistics",
                error: error.message
            });
        }
    }
);


// ======================================
// POST /api/kaggle/train
// TRAIN AI PROPENSITY MODEL
// ======================================

router.post(
    "/train",
    verifyAdminOrManager,
    async (req, res) => {
        try {
            // Check required files.
            if (!fs.existsSync(CSV_PATH)) {
                return res.status(404).json({
                    success: false,
                    message: "Leads.csv not found inside backend/data"
                });
            }

            if (!fs.existsSync(JSON_PATH)) {
                return res.status(404).json({
                    success: false,
                    message: "Import the Kaggle dataset before training"
                });
            }

            if (!fs.existsSync(ML_SCRIPT_PATH)) {
                return res.status(404).json({
                    success: false,
                    message: "AI training script not found at backend/ml/train_model.py"
                });
            }

            console.log(
                "Starting AI propensity model training..."
            );

            // Execute Python training script.
            const { stdout } = await execFileAsync(
                PYTHON_COMMAND,
                [
                    ML_SCRIPT_PATH,
                    "train"
                ],
                {
                    timeout: 300000,
                    maxBuffer: 20 * 1024 * 1024,
                    windowsHide: true
                }
            );

            // Read Python JSON output.
            const result = JSON.parse(
                stdout.trim()
            );

            if (!result.success) {
                throw new Error(
                    result.message ||
                    "AI model training failed"
                );
            }

            // Confirm that model file was generated.
            if (!fs.existsSync(MODEL_PATH)) {
                throw new Error(
                    "Model training finished, but the model file was not created."
                );
            }

            // Read existing CRM-compatible Kaggle leads.
            const leads = await readLeads();

            // Create a map of AI predictions.
            const scoreMap = new Map(
                result.scores.map(item => [
                    String(item.id),
                    item
                ])
            );

            let scoredCount = 0;

            // Update existing lead records.
            const updatedLeads = leads.map(lead => {
                const prediction = scoreMap.get(
                    String(lead.id)
                );

                if (!prediction) {
                    return lead;
                }

                scoredCount++;

                return {
                    ...lead,

                    propensityScore:
                        prediction.propensityScore,

                    propensityBand:
                        prediction.propensityBand,

                    propensityModelVersion:
                        result.modelVersion
                };
            });

            // Save AI scores in the existing JSON file.
            await fs.promises.writeFile(
                JSON_PATH,
                JSON.stringify(
                    updatedLeads,
                    null,
                    2
                ),
                "utf8"
            );

            console.log(
                `AI scoring completed for ${scoredCount} leads`
            );

            return res.status(200).json({
                success: true,

                message: "AI propensity scoring completed successfully",

                modelVersion: result.modelVersion,

                totalTrainingRecords:
                    result.totalTrainingRecords,

                totalLeads:
                    leads.length,

                totalScored:
                    scoredCount,

                evaluation:
                    result.evaluation
            });

        } catch (error) {
            console.error(
                "AI propensity training error:",
                error
            );

            return res.status(500).json({
                success: false,

                message: "AI model training or scoring failed",

                error: error.message
            });
        }
    }
);


// ======================================
// EXPORT ROUTER
// ======================================

module.exports = router;
