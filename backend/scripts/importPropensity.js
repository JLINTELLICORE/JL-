// Copies the best customers of the team head's latest call list into the CRM.
// Her tables must be in the "propensity" schema first (load_into_app.sql).
// Run from the backend folder:  node scripts/importPropensity.js 1500
//
// It takes the customers in her order (call_rank) and leaves out the ones that are already
// finished in her file ("Went Ahead" and "Not Interested"). It is safe to run again: customers
// that are already in the CRM get the new scores and keep their rep, status and calls.
require("dotenv").config();
const prisma = require("../prismaClient");
const { buildCustomerDoc, toColumns, DETAIL_FIELDS, MIN_DETAIL_FIELDS } = require("../services/customerDiff");

const LIMIT = Math.max(1, Math.floor(Number(process.argv[2]) || 500));
const orBlank = (v) => v ?? "";

function toFields(r) {
    const held = [
        r.has_credit_card && "Credit Card",
        r.has_fixed_deposit && "Fixed Deposit",
        r.has_personal_loan && "Personal Loan"
    ].filter(Boolean).join(", ");

    return {
        customer_id: r.customer_id,
        name: r.customer_name,
        email: r.email || "",
        phone: r.phone_number || "",
        city: r.city || "",
        employment_type: r.occupation_type || "",
        monthly_income: r.annual_income ? Math.round(r.annual_income / 12) : "",
        credit_score: orBlank(r.credit_bureau_score),
        existing_products: held,
        product_interest: r.product_name,
        interest: r.tier,
        propensity_score_demo: Math.round(r.ensemble_prob * 100),
        propensity_tier_demo: r.tier,
        lead_status: "New",
        // Compulsory yes / no values
        has_credit_card: r.has_credit_card,
        has_fixed_deposit: r.has_fixed_deposit,
        has_loan: r.has_personal_loan,
        // The nine detail values (at least 6 are needed)
        age: orBlank(r.age),
        occupation_type: orBlank(r.occupation_type),
        annual_income: orBlank(r.annual_income),
        tenure_years: orBlank(r.tenure_years),
        credit_bureau_score: orBlank(r.credit_bureau_score),
        avg_balance: orBlank(r.avg_balance),
        fd_page_visits_30d: orBlank(r.fd_page_visits_30d),
        salary_account: orBlank(r.salary_account),
        bureau_max_dpd_12m: orBlank(r.bureau_max_dpd_12m),
        // From her model
        reason: r.reason || "",
        also_qualified_for: r.also_qualified_for || "",
        bank_call_status: r.status,
        call_rank: r.call_rank,
        run_date: r.run_date
    };
}

async function main() {
    const rows = await prisma.$queryRawUnsafe(`
        SELECT customer_id, customer_name, email, phone_number, city, age, occupation_type,
               annual_income::float8 AS annual_income, tenure_years::float8 AS tenure_years,
               credit_bureau_score, avg_balance::float8 AS avg_balance, fd_page_visits_30d,
               salary_account, bureau_max_dpd_12m,
               has_credit_card, has_fixed_deposit, has_personal_loan,
               product_name, tier, ensemble_prob::float8 AS ensemble_prob,
               reason, also_qualified_for, status, call_rank, run_date::text AS run_date
        FROM propensity.v_call_list
        WHERE status NOT IN ('Went Ahead', 'Not Interested')
        ORDER BY call_rank
        LIMIT ${LIMIT}`);

    const saved = await prisma.customer.findMany({
        where: { id: { in: rows.map((r) => r.customer_id) } },
        select: { id: true, details: true }
    });
    const savedById = new Map(saved.map((c) => [c.id, c]));
    const toAdd = [];
    const toUpdate = [];
    const leftOut = [];

    for (const r of rows) {
        const fields = toFields(r);
        const filled = DETAIL_FIELDS.filter((f) => fields[f] !== "").length;
        if (!fields.email || !fields.phone || filled < MIN_DETAIL_FIELDS) {
            leftOut.push(`${r.customer_id} ${r.customer_name}`);
            continue;
        }

        const doc = buildCustomerDoc(fields, r.customer_id);
        const old = savedById.get(r.customer_id);

        if (!old) {
            toAdd.push({ id: r.customer_id, ...toColumns(doc, r.customer_id), details: doc });
        } else {
            // Keep the owner, status and call data; refresh only what the model sends.
            const { status, assignedTo, callbacks, lead_status, preferred_time, preferredTime, ...fresh } = doc;
            const merged = { ...(old.details || {}), ...fresh };
            const { status: keep, externalId, ...columns } = toColumns(merged, r.customer_id);
            toUpdate.push({
                where: { id: r.customer_id },
                data: { ...columns, details: merged },
                select: { id: true }
            });
        }
    }

    // Save in small groups, so that a big list does not take many minutes.
    for (let i = 0; i < toAdd.length; i += 100) {
        await prisma.customer.createMany({ data: toAdd.slice(i, i + 100) });
        console.log(`Added ${Math.min(i + 100, toAdd.length)} of ${toAdd.length}`);
    }
    for (let i = 0; i < toUpdate.length; i += 5) {
        await Promise.all(toUpdate.slice(i, i + 5).map((change) => prisma.customer.update(change)));
    }

    console.log(`Done. Added ${toAdd.length}, updated ${toUpdate.length}, left out ${leftOut.length}.`);
    if (leftOut.length) console.log("Left out (not enough details):", leftOut.join(", "));
}

main()
    .catch((e) => {
        console.error(e.message);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());