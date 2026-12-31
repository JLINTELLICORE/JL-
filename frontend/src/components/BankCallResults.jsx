import { useEffect, useState } from "react";
import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import API from "../api";
import { CHART_COLORS, CHART_UI, TOOLTIP_PROPS, X_AXIS_PROPS } from "../chartTheme";

const RESULTS = [
    "Went Ahead",
    "Interested",
    "Interested in Another Product",
    "Asked to Contact Later",
    "Unable to Reach",
    "Not Interested"
];
const format = (n) => Number(n).toLocaleString("en-IN");
const sum = (rows) => rows.reduce((total, r) => total + r.count, 0);

// Manager dashboard: the call results that came with the customer file (sample data).
export default function BankCallResults() {
    const [data, setData] = useState(null);
    const [failed, setFailed] = useState(false);

    useEffect(() => {
        let open = true;
        API.get("/bank-results")
            .then((res) => open && setData(res.data))
            .catch(() => open && setFailed(true));
        return () => { open = false; };
    }, []);

    if (data && !data.available) return null;

    const rows = data?.rows || [];
    const called = rows.filter((r) => RESULTS.includes(r.status));
    const chart = RESULTS.map((name) => ({ name, customers: sum(called.filter((r) => r.status === name)) }));
    const products = [...new Set(rows.map((r) => r.product))].map((product) => {
        const mine = called.filter((r) => r.product === product);
        return {
            product,
            onList: sum(rows.filter((r) => r.product === product)),
            called: sum(mine),
            sold: sum(mine.filter((r) => r.status === "Went Ahead"))
        };
    });

    return (
        <div className="bg-white p-6 rounded-2xl card-shadow">
            <div className="flex flex-wrap items-center gap-3">
                <h3 className="text-lg font-bold text-slate-900">Call Results from Customer File</h3>
                <span className="rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-800">Sample data</span>
            </div>
            <p className="text-sm text-slate-500 mt-1 mb-4">
                These results came with the customer file. They are not calls made in this application.
            </p>

            {failed && <p className="py-10 text-center text-slate-500">The call results could not be loaded. Open this page again.</p>}
            {!failed && !data && <p className="py-10 text-center text-slate-500">Loading call results...</p>}

            {data && (
                <div className="grid grid-cols-1 @4xl:grid-cols-2 gap-8 items-center">
                    <ResponsiveContainer width="100%" height={280}>
                        <BarChart data={chart} layout="vertical" margin={{ right: 48 }}>
                            <XAxis type="number" hide />
                            <YAxis type="category" dataKey="name" width={190} {...X_AXIS_PROPS} />
                            <Tooltip {...TOOLTIP_PROPS} formatter={(v) => [format(v), "Customers"]} />
                            <Bar dataKey="customers" fill={CHART_COLORS.primary} radius={[0, 4, 4, 0]} barSize={20}>
                                <LabelList dataKey="customers" position="right" formatter={format} fill={CHART_UI.text} fontSize={12} />
                            </Bar>
                        </BarChart>
                    </ResponsiveContainer>

                    <div className="overflow-x-auto">
                        <table className="w-full text-sm text-left">
                            <thead className="bg-slate-50 text-slate-500">
                                <tr>
                                    <th className="p-3">Product</th>
                                    <th className="p-3 text-right">On call list</th>
                                    <th className="p-3 text-right">Called</th>
                                    <th className="p-3 text-right">Went ahead</th>
                                </tr>
                            </thead>
                            <tbody>
                                {products.map((p) => (
                                    <tr key={p.product} className="border-b">
                                        <td className="p-3 font-medium">{p.product}</td>
                                        <td className="p-3 text-right">{format(p.onList)}</td>
                                        <td className="p-3 text-right">{format(p.called)}</td>
                                        <td className="p-3 text-right">{format(p.sold)}</td>
                                    </tr>
                                ))}
                                <tr className="font-bold">
                                    <td className="p-3">Total</td>
                                    <td className="p-3 text-right">{format(sum(rows))}</td>
                                    <td className="p-3 text-right">{format(sum(called))}</td>
                                    <td className="p-3 text-right">{format(chart[0].customers)}</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>
            )}
        </div>
    );
}