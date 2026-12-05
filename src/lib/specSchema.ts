import { z } from "zod";

export const specSchema = z.object({
  entity: z.enum(["sale", "shift", "cost", "marketing", "purchase"]),
  fields: z.array(
    z.object({
      field: z.string().max(40),
      source: z.string().max(200).nullable(),
      dateSource: z.string().max(200).nullable().optional(),
      constant: z.string().max(200).nullable().optional(),
    }),
  ).max(30),
  dateOrder: z.enum(["dmy", "mdy", "ymd"]),
  amountsIncludeVat: z.boolean(),
  vatRate: z.number().min(0).max(0.5),
  durationUnit: z.enum(["hours", "minutes"]),
  labourOncost: z.number().min(0).max(1),
  dropDuplicates: z.boolean().optional(),
});
