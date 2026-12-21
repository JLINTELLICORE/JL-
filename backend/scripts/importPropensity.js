// Copies the top N customers of the latest call list (propensity schema) into the CRM.
// Run from the backend folder:  node scripts/importPropensity.js 500
require("dotenv").config();
const prisma = require("../prismaClient");
const { buildCustomerDoc, toColumns } = require("../services/customerDiff");

const LIMIT = Number(process.argv[2]) || 500;

async function main() {
    const rows = await prisma.$queryRawUnsafe(`
        SELECT customer_id, customer_name, email, phone_number, city, age, occupation_type,
               annual_income::float8 AS annual_income, credit_bureau_score,
               has_credit_card, has_fixed_deposit, has_personal_loan,
               product_name, tier, ensemble_prob::float8 AS ensemble_prob,
               reason, also_qualified_for, call_rank, run_date::text AS run_date
        FROM propensity.v_call_list
        ORDER BY call_rank
        LIMIT ${Math.floor(LIMIT)}`);

    let added = 0;
    let updated = 0;

    for (const r of rows) {
        const held = [
            r.has_credit_card && "Credit Card",
            r.has_fixed_deposit && "Fixed Deposit",
            r.has_personal_loan && "Personal Loan"
        ].filter(Boolean).join(", ");

        const fields = {
            customer_id: r.customer_id,
            name: r.customer_name,
            email: r.email || "",
            phone: r.phone_number || "",
            city: r.city || "",
            age: r.age ?? "",
            employment_type: r.occupation_type || "",
            monthly_income: r.annual_income ? Math.round(r.annual_income / 12) : "",
            credit_score: r.credit_bureau_score ?? "",
            existing_products: held,
            product_interest: r.product_name,
            interest: r.product_name,
            propensity_score_demo: Math.round(r.ensemble_prob * 100),
            propensity_tier_demo: r.tier,
            lead_status: "New",
            reason: r.reason || "",
            also_qualified_for: r.also_qualified_for || "",
            call_rank: r.call_rank,
            run_date: r.run_date
        };
        const doc = buildCustomerDoc(fields, r.customer_id);

        const old = await prisma.customer.findUnique({ where: { id: r.customer_id } });
        if (!old) {
            await prisma.customer.create({
                data: { id: r.customer_id, ...toColumns(doc, r.customer_id), details: doc }
            });
            added++;
        } else {
            // Keep the owner, status and call data; refresh only what the model sends.
            const { status, assignedTo, callbacks, lead_status, ...fresh } = doc;
            const merged = { ...(old.details || {}), ...fresh };
            const { status: keep, externalId, ...columns } = toColumns(merged, r.customer_id);
            await prisma.customer.update({
                where: { id: r.customer_id },
                data: { ...columns, details: merged }
            });
            updated++;
        }
    }

    console.log(`Done. Added ${added}, updated ${updated}.`);
}

main()
    .catch((e) => {
        console.error(e.message);
        process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());