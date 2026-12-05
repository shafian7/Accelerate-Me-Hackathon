import { z } from "zod";
import { ENTITY_IDS, type EntityId } from "./canonical";

export const specSchema = z.object({
  entity: z.enum(ENTITY_IDS as [EntityId, ...EntityId[]]),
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
  shiftKind: z.enum(["actual", "planned"]).optional(),
  ledgerSign: z.enum(["negative-out", "positive-out"]).optional(),
});
