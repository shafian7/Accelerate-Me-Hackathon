import UploadFlow from "@/components/UploadFlow";

export const metadata = { title: "Import data — ProfitLens" };

export default function UploadPage() {
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold">Import a CSV</h1>
        <p className="mt-1 max-w-2xl text-stone-600">
          Any layout works: till (EPOS) sales, rota or timesheets, an overheads sheet, or marketing spend. We suggest how the columns match, you confirm, and we check the totals with you before anything is saved.
        </p>
      </div>
      <UploadFlow />
    </div>
  );
}
