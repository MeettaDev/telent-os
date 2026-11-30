import { currencyRateResponse } from "@/features/universities/catalog-routes";
import { getCurrencyRate } from "@/lib/server/catalog";
import { getStaff } from "@/lib/server/staff";

export async function GET() {
  return currencyRateResponse({
    getStaff,
    getCurrencyRate: () => getCurrencyRate(),
  });
}
