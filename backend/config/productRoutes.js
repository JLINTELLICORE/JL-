// backend/config/productRoutes.js
//
// Reps
//   S001  Loan only
//   S002  Card only
//   S003  Fixed Deposit + Card
//   S004  Fixed Deposit + Loan
//
// primary : the rep(s) who work this product on a normal day
// cover   : other reps who hold this product; they take it only when every primary is on leave
const PRODUCT_ROUTES = {
    "Personal Loan": { primary: ["S001"], cover: ["S004"] },
    "Home Loan": { primary: ["S001"], cover: ["S004"] },
    "Car Loan": { primary: ["S001"], cover: ["S004"] },
    "Business Loan": { primary: ["S001"], cover: ["S004"] },
    "Education Loan": { primary: ["S001"], cover: ["S004"] },

    "Credit Card": { primary: ["S002"], cover: ["S003"] },

    "Fixed Deposit": { primary: ["S003", "S004"], cover: [] }
};

module.exports = { PRODUCT_ROUTES };