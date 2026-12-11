import { z } from "zod";

export const createRequestSchema = z.object({
  citizen_name: z.string().trim().max(120).default(""),
  brigade_key: z.enum(["emergency", "social-health", "neighborhood-security"]),
  brigade_name: z.string().trim().min(1).max(100),
  subtopic: z.string().trim().min(1).max(140),
  description: z.string().trim().max(1200).default(""),
  latitude: z.number().finite().min(-90).max(90),
  longitude: z.number().finite().min(-180).max(180),
  reference: z.string().trim().max(200).default(""),
});

export const updateRequestSchema = z.object({
  status: z.enum(["accepted", "unavailable", "scheduled", "attended"]),
  provider_name: z.string().trim().min(1).max(160).optional(),
  scheduled_for: z.string().datetime({ offset: true }).optional(),
  attention_place: z.string().trim().min(1).max(200).optional(),
}).superRefine((value, context) => {
  if (value.status === "scheduled" && (!value.provider_name || !value.scheduled_for || !value.attention_place)) {
    context.addIssue({ code: "custom", message: "Para programar se requiere proveedor, fecha y lugar." });
  }
});
