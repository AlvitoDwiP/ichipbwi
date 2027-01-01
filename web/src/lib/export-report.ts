import * as XLSX from 'xlsx';

export interface ReportExportPayload {
  periodLabel: string;
  summary: {
    omzet_makanan: number;
    total_ongkir: number;
    pengeluaran_approved: number;
    laba_bersih: number;
  };
  piutang: {
    ready: number;
    po: number;
    total: number;
  };
  bestSellers: Array<{
    menu_name: string;
    total_qty: number;
    avg_rating: number | null;
    rating_count: number;
  }>;
  expenses: Array<{
    expense_date: string;
    category: string;
    description: string;
    amount: number;
    status: string;
    submitted_by_name?: string;
  }>;
}

export function exportFinanceToExcel(data: ReportExportPayload): void {
  const wb = XLSX.utils.book_new();

  const ringkasanRows = [
    { Metrik: 'Periode', Nilai: data.periodLabel },
    { Metrik: 'Omzet Makanan (Cash Basis)', Nilai: data.summary.omzet_makanan },
    { Metrik: 'Total Ongkir (Terpisah)', Nilai: data.summary.total_ongkir },
    { Metrik: 'Pengeluaran Disetujui', Nilai: data.summary.pengeluaran_approved },
    { Metrik: 'Laba Bersih', Nilai: data.summary.laba_bersih },
    { Metrik: 'Piutang Ready', Nilai: data.piutang.ready },
    { Metrik: 'Piutang PO', Nilai: data.piutang.po },
    { Metrik: 'Total Piutang', Nilai: data.piutang.total },
  ];
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(ringkasanRows), 'Ringkasan');

  const bestRows = data.bestSellers.map((b, idx) => ({
    Peringkat: idx + 1,
    Menu: b.menu_name,
    Terjual: b.total_qty,
    Rating: b.avg_rating ?? '-',
    Jumlah_Ulasan: b.rating_count,
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(bestRows), 'Best_Seller');

  const expRows = data.expenses.map((e) => ({
    Tanggal: e.expense_date,
    Kategori: e.category,
    Keterangan: e.description,
    Nominal: e.amount,
    Status: e.status,
    Diajukan_Oleh: e.submitted_by_name || '-',
  }));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(expRows), 'Pengeluaran');

  const filename = `laporan-ichip-${data.periodLabel.replace(/[^a-zA-Z0-9_-]/g, '_')}.xlsx`;
  XLSX.writeFile(wb, filename);
}
