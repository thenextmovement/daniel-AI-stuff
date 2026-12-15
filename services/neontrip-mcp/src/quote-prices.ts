import { Pool } from "pg";
import { z } from "zod";
import { GatewayError } from "./errors.js";

const key = z.string().regex(/^[a-z0-9_]{1,60}$/);
const positiveMeasure = z.number().finite().min(0.1).max(10_000);
const mounts = ["loose_letters", "backboard", "transparent_backboard", "raceway", "freestanding", "cut_to_letter", "separate_lines"] as const;

export const quotePriceSchema = z.object({
  supplier: z.string().trim().min(1).max(80).default("Quentin").describe("Name des Lieferanten"),
  family: key.describe("Produktfamilie, z. B. 3d, led_neon, lightbox, nonlit_acrylic"),
  execution: key.optional().describe("Ausführung, z. B. backlit, frontlit, full_glow, mini_full_glow, neon_flex, ultra_thin_acrylic oder double_sided"),
  width_cm: positiveMeasure,
  height_cm: positiveMeasure,
  mounting: z.enum(mounts).optional(),
  shipping_context: z.enum(["individual", "shared", "sea", "mixed"]).optional()
    .describe("Quentin: Einzelversand, Sammelversand, Seefracht oder untrennbare Mischoption. Nur bei belegter Angabe setzen."),
  letter_longest_side_sum_cm: z.number().finite().positive().max(10000).optional()
    .describe("Nur für ein reines, vollständig vermessenes, einheitlich beleuchtetes Einzelbuchstabenmotiv ohne Extras. Summe max(Breite, Höhe) je Zeichen in cm."),
  lightbox_shape: z.enum(["square", "rectangular", "round", "custom"]).optional()
    .describe("Form der Leuchtbox. Rund nur bei belegtem Durchmesser, diesen als Breite und Höhe angeben."),
  lightbox_variant: z.enum(["standard", "thin_acrylic", "budget_polycarbonate"]).optional()
    .describe("Polnische Leuchtbox-Ausführung, Standard = 3 mm Acryl."),
  character_count: z.number().int().min(1).max(2000).optional(),
  text_rows: z.number().int().min(1).max(50).optional(),
  layout: key.optional().describe("Layout des Motivs, z. B. text_only, logo_only, logo_left_text_right oder logo_above_text"),
  tube_layout: z.enum(["single_line", "double_line", "mixed"]).optional(),
  environment: z.enum(["indoor", "outdoor"]).optional(),
  uv_print: z.boolean().optional(),
}).strict();

type QuoteRequest = z.output<typeof quotePriceSchema>;

export const QUOTE_PRICE_SQL = `
with input as (
  select $1::text as supplier, $2::text as family, $3::text as execution,
         $4::numeric as width, $5::numeric as height, $6::text as wanted_mount,
         $7::integer as character_count, $8::text as layout, $9::text as environment, $10::boolean as uv_print, $11::integer as text_rows, $12::text as tube_layout, $13::text as lightbox_shape
),
candidates as (
  select m.text as mount_evidence, o.trello_card_id, o.trello_card_url, o.source_attachment_url, p.line_key,
         p.original_product_type, p.execution, p.width_cm, p.height_cm, p.depth_cm,
         p.shape, p.material, p.backboard, p.mounting, p.part_count, p.use_environment, p.uv_print,
         p.character_count, p.design_profile->>'summary' as design_summary, p.packaging_dimensions_cm,
         p.production_price,
         case when i.supplier='Quentin' and (
           (nullif(trim(o.joint_order_note),'') is not null and
             coalesce(p.design_profile#>>'{v2,logistics,shipping_scope}', '') <> 'individual') or
           lower(coalesce(p.design_profile#>>'{v2,logistics,shipping_scope}',p.design_profile#>>'{v2_draft,logistics,shipping_scope}','')) in ('shared','joint','combined')
           or coalesce(p.other_details,'') ~* 'sammelversand|combined shipping|shared shipping|joint shipping'
         ) then null else p.shipping_price end as shipping_price, p.total_price,
         p.review_status,
         1.4 * abs(ln(greatest(p.width_cm,p.height_cm)/greatest(i.width,i.height)))
           + abs(ln(least(p.width_cm,p.height_cm)/least(i.width,i.height)))
           + case when i.lightbox_shape is null then 0
                  when i.lightbox_shape = 'round' and lower(p.shape) in ('circle','round','circular') then 0
                  when lower(p.shape) = i.lightbox_shape then 0
                  when p.shape is null then 0.1
                  when i.lightbox_shape = 'square' and lower(p.shape) = 'rectangular' then 0.12
                  else 0.36 end
           + case when i.character_count > 0 and p.character_count > 0
                then 0.18 * abs(ln(p.character_count::numeric / i.character_count)) else 0 end
           + case when i.layout is not null and p.design_profile->>'layout' is not null
                     and p.design_profile->>'layout' <> i.layout then 0.12 else 0 end
           + case when i.text_rows is not null and jsonb_typeof(p.design_profile->'text_rows')='number'
                     and p.design_profile->>'text_rows' <> i.text_rows::text then 0.12 else 0 end
           + case when i.tube_layout is not null and p.design_profile->>'tube_layout' is not null
                     and p.design_profile->>'tube_layout' <> i.tube_layout then 0.12 else 0 end
           + case when i.environment is not null and p.use_environment is not null
                     and lower(p.use_environment) <> i.environment then 0.08 else 0 end
           + case when i.uv_print is not null and p.uv_print is not null
                     and p.uv_print <> i.uv_print then 0.08 else 0 end
           + case
             when i.wanted_mount is null then 0
             when i.wanted_mount = 'freestanding' and m.standing then 0
             when i.wanted_mount = 'loose_letters' and m.text ~ 'loose[ _-]*letters' then 0
             when i.wanted_mount = 'loose_letters' and i.family='3d' and i.supplier='Quentin' and m.text ~ '(individual|loose)[ _-]*letter' then 0
             when i.wanted_mount = 'loose_letters'
               and lower(trim(coalesce(p.backboard,''))) in ('no','none','ohne','no backboard') then 0.08
             when i.wanted_mount = 'transparent_backboard'
               and m.text ~ 'transparen|clear acrylic|durchsichtig' then 0
             when i.wanted_mount = 'backboard'
               and m.text ~ 'backboard|back panel|cut to shape|cut to board|rückplatte' then 0
             when i.wanted_mount = 'raceway' and m.text ~ 'raceway|rails?|schiene' then 0
             when m.text = '' then 0.35
             else 0.95
           end as distance
  from input i
  join quoting.offers o on o.supplier=i.supplier and o.is_current
  join quoting.offer_positions p on p.offer_id=o.id and (p.product_family=i.family or (i.family='3d' and i.execution='full_glow' and p.product_family='full_glow'))
  cross join lateral (select lower(concat_ws(' ',nullif(trim(p.mounting),''),nullif(trim(p.backboard),''),
    case when i.family='3d' and i.supplier='Quentin' then p.design_profile#>>'{v2,construction,mounting_detail}' end,
    case when i.family='3d' and i.supplier='Quentin' and p.original_product_type ~* 'raceway|on rails?|schiene' then 'raceway' end)) as text) carrier
  cross join lateral (select carrier.text,
    concat_ws(' ', carrier.text, p.original_product_type) ~* '(^|[^a-z])(stand|free[ _-]*standing|standfuß|standfuss|freistehend)([^a-z]|$)' as standing) m
  where (i.execution is null or p.execution=i.execution
          or (i.family='lightbox' and i.execution='double_sided' and p.execution='double_sided_lightbox')
          or (i.family='lightbox' and i.execution='double_sided' and p.execution in ('metal','acrylic')
              and p.original_product_type ~* 'double[ -]?sided')
          or (i.family='lightbox' and i.execution='single_sided' and p.execution='single_sided_lightbox')
          or (i.execution='full_glow' and p.execution is null
              and p.original_product_type ~* 'full[ _-]*glow' and p.original_product_type !~* 'mini'))
    and (i.supplier <> 'Quentin' or (
      lower(coalesce(p.design_profile#>>'{v2,logistics,shipping_method}',p.design_profile#>>'{v2_draft,logistics,shipping_method}','')) not in ('sea','ocean','mixed','ocean freight','sea freight')
      and (p.design_profile#>>'{v2,logistics,shipping_method}' in ('air','road','rail','express')
           or coalesce(p.other_details,'') !~* '(^|[^a-z])(ocean|sea)([^a-z]|$)|seefracht')
    ))
    and (i.wanted_mount is distinct from 'freestanding' or m.standing)
    and (i.supplier <> 'Quentin' or i.family <> '3d' or i.wanted_mount is null or (
      m.text !~ '(^|[^a-z])mixed([^a-z]|$)'
      and (i.wanted_mount not in ('backboard','transparent_backboard') or m.text !~ 'raceway|rails?|schiene')
      and (i.wanted_mount <> 'raceway' or m.text !~ 'back[ _-]*(panel|board)|acrylic plate')
    ))
    and (i.family <> '3d' or i.supplier <> 'Quentin' or i.wanted_mount is null or i.wanted_mount='freestanding' or not m.standing)
    and (i.wanted_mount is distinct from 'loose_letters' or
      case when i.family='3d' and i.supplier='Quentin' then
        m.text ~ '(loose|individual)[ _-]*letter'
        and concat_ws(' ',m.text,p.original_product_type) !~* 'raceway|rails?|schiene|back[ _-]*(panel|board)|cut[ _-]*to[ _-]*board|acrylic plate|mixed|backing pipes'
      else m.text ~ 'loose[ _-]*letters' or m.text = ''
        or lower(trim(coalesce(p.backboard,''))) in ('no','none','ohne','no backboard') end)
    and (i.wanted_mount is distinct from 'transparent_backboard'
         or m.text ~ 'transparen|clear acrylic|durchsichtig')
    and (i.wanted_mount is distinct from 'backboard'
         or (m.text ~ 'backboard|back[ _-]*panel|cut[ _-]*to[ _-]*(shape|board)|rückplatte|acrylic plate'
             and m.text !~ 'loose[ _-]*letters|no backboard|ohne rückplatte'))
    and (i.wanted_mount is distinct from 'raceway' or m.text ~ 'raceway|rails?|schiene')
    and (i.wanted_mount is distinct from 'cut_to_letter' or m.text ~ 'cut[ _-]*to[ _-]*letters?')
    and (i.wanted_mount is distinct from 'separate_lines' or m.text ~ 'separate[ _-]*lines|multiple[ _-]*lines|einzelne zeilen')
    and not (i.execution='backlit' and coalesce(p.original_product_type,'') ~* 'front.?lit|front.? and back|non.?lit|unbeleuchtet|full[ _-]*glow')
    and i.width>0 and i.height>0 and p.width_cm>0 and p.height_cm>0
    and (p.quantity=1 or p.quantity is null) and (p.production_price>0 or p.shipping_price>0)
    and coalesce(p.review_status,'pending') not in ('rejected','invalid')
    and o.trello_card_url is not null and o.source_attachment_url is not null
),
one_variant as (
  select distinct on (trello_card_id) *
  from candidates
  where distance <= 1.15
  order by trello_card_id, distance, source_attachment_url, line_key
)
select *
from one_variant
order by distance, trello_card_id, line_key
limit 3;
`;

type QuoteReference = {
  mount_evidence: string;
  production_price: string | null;
  shipping_price: string | null;
};

const quotePools = new Map<string, Pool>();

export function quoteSearchParameters(request: QuoteRequest) {
  const execution = request.execution === "double_sided_lightbox" ? "double_sided"
    : request.execution === "single_sided_lightbox" ? "single_sided"
    : request.execution ?? (request.family === "led_neon" ? "neon_flex" : null);
  const mounting = request.mounting ?? (request.family === "3d" && execution === "backlit" ? "loose_letters" : null);
  const isConventionalLightbox = request.family === "lightbox" &&
    (execution === "double_sided" || execution === "single_sided");
  const lightboxShape = isConventionalLightbox
    ? request.lightbox_shape ?? (request.width_cm === request.height_cm ? "square" : "rectangular")
    : null;
  const comparePoland = isConventionalLightbox && ["quentin", "taniekasetony"].includes(request.supplier.toLowerCase());
  return {
    execution,
    mounting,
    lightboxShape,
    comparePoland,
    values: [
      comparePoland ? "Quentin" : request.supplier, request.family, execution,
      request.width_cm, request.height_cm,
      mounting, request.character_count ?? null, request.layout ?? null, request.environment ?? null,
      request.uv_print ?? null, request.text_rows ?? null, request.tube_layout ?? null, lightboxShape,
    ],
  };
}

function averagePrice(prices: (string | null)[]) {
  const available = prices.filter((price): price is string => price !== null)
    .map(Number).filter((price) => Number.isFinite(price) && price >= 0);
  if (!available.length) return { amount: null, references: 0 };
  const average = available.reduce((sum, price) => sum + price, 0) / available.length;
  const increment = average >= 100 ? 10 : 1;
  return { amount: Math.round(average / increment) * increment, references: available.length };
}

export function estimateQuotePrices<T extends QuoteReference>(references: T[], mounting: string | null, request?: QuoteRequest) {
  // For a no-board request, an empty mounting field is only a supplementary reference.
  const comparable = mounting === "loose_letters" ? references.filter((row) => row.mount_evidence !== "") : references;
  // 2026-12-15: medians of price / sum(max(width,height)) on 21 frontlit and 23 backlit signs.
  const basis = request?.execution === "frontlit" ? { rate: 1.384283383335965, n: 21, min: 81.34, max: 1091.39, minW: 60, maxW: 1100, minH: 7.7, maxH: 78.71 }
    : request?.execution === "backlit" ? { rate: 1.422664517485458, n: 23, min: 68.2, max: 575.93, minW: 50, maxW: 601.34, minH: 7.39, maxH: 94.5 } : null;
  const cm = request?.letter_longest_side_sum_cm;
  const long = Math.max(request?.width_cm ?? 0, request?.height_cm ?? 0);
  const short = Math.min(request?.width_cm ?? 0, request?.height_cm ?? 0);
  const useFormula = basis && cm && request?.supplier === "Quentin" && request.family === "3d"
    && request.mounting === "loose_letters" && request.layout === "text_only" && !request.uv_print
    && cm >= basis.min && cm <= basis.max && long >= basis.minW && long <= basis.maxW
    && short >= basis.minH && short <= basis.maxH;
  const separateFreight = request?.supplier !== "Quentin" || !request.shipping_context || request.shipping_context === "individual";
  const cardProduction = averagePrice(comparable.map((row) => row.production_price));
  const freight = separateFreight ? comparable.flatMap(({ shipping_price }) =>
    shipping_price === null || !Number.isFinite(+shipping_price) || +shipping_price < 0 ? [] : [+shipping_price]) : [];
  const cardShipping = averagePrice(freight.map(String));
  const cents = (value: number) => Math.round(value * 100) / 100;
  const production = useFormula
    ? { amount: cents(cm * basis.rate), references: basis.n, method: "letter_median", usd_per_cm: basis.rate }
    : cardProduction;
  // Fitted on 44 single signs. Artwork dimensions are not package dimensions.
  const shipping = useFormula && separateFreight
    ? { amount: cents(Math.exp(0.3039725918937) * long ** 0.7169946806300329 * short ** 0.44873551867121647),
        references: 44, method: "sign_size_estimate" }
    : cardShipping;
  const shippingMean = freight.length ? freight.reduce((sum, value) => sum + value, 0) / freight.length : null;
  return {
    production,
    shipping,
    total: production.amount === null || shipping.amount === null ? null : cents(production.amount + shipping.amount),
    ...(useFormula ? {
      // Preserve the original check field for existing clients.
      production_check: { ...production, difference_from_reference: cardProduction.amount === null ? null
        : cents(production.amount! - cardProduction.amount) },
      reference_check: {
        production: cardProduction,
        shipping: {
          references: freight.length,
          min: freight.length ? Math.min(...freight) : null,
          max: freight.length ? Math.max(...freight) : null,
          mean: shippingMean === null ? null : cents(shippingMean),
          difference_from_mean: shippingMean === null || shipping.amount === null ? null : cents(shipping.amount - shippingMean),
          outside_range: !freight.length || shipping.amount === null ? null
            : shipping.amount < Math.min(...freight) || shipping.amount > Math.max(...freight),
        },
        check_large_parts: long >= 250,
      },
    } : {}),
    references,
    assessment: comparable.length >= 3 ? "comparables" : comparable.length ? "limited_comparables" : "no_confirmed_comparables",
  };
}

const POLISH_LIGHTBOX_PRICE_SQL = `
select supplier, price_list_date::text, shape, variant, execution, source_url,
       width_cm::float8, height_cm::float8, production_eur::float8,
       print_both_sides_eur::float8, shipping_min_eur::float8, shipping_max_eur::float8,
       round(production_eur + shipping_min_eur, 2)::float8 as total_without_print_min_eur,
       round(production_eur + shipping_max_eur, 2)::float8 as total_without_print_max_eur,
       round(production_eur + print_both_sides_eur + shipping_min_eur, 2)::float8 as total_with_print_min_eur,
       round(production_eur + print_both_sides_eur + shipping_max_eur, 2)::float8 as total_with_print_max_eur
from quoting.supplier_lightbox_prices
where supplier = 'TanieKasetony' and execution = 'double_sided'
  and shape = $1 and variant = $2
  and greatest(width_cm,height_cm) = greatest($3::numeric,$4::numeric)
  and least(width_cm,height_cm) = least($3::numeric,$4::numeric)
order by price_list_date desc
limit 1
`;

export async function estimateNeontripQuote(request: QuoteRequest, connectionString: string) {
  const { execution, mounting, values, lightboxShape, comparePoland } = quoteSearchParameters(request);
  let pool = quotePools.get(connectionString);
  if (!pool) {
    pool = new Pool({ connectionString, max: 3, connectionTimeoutMillis: 4_000, query_timeout: 7_000 });
    pool.on("error", () => { /* An idle connection can close; the pool reconnects on the next query. */ });
    quotePools.set(connectionString, pool);
  }
  try {
    const quentinLookup = pool.query<QuoteReference>(QUOTE_PRICE_SQL, values);
    const polandLookup = comparePoland && lightboxShape !== "custom"
      ? pool.query(POLISH_LIGHTBOX_PRICE_SQL, [
          lightboxShape, request.lightbox_variant ?? "standard", request.width_cm, request.height_cm,
        ])
      : null;
    const [{ rows }, poland] = await Promise.all([quentinLookup, polandLookup]);
    const estimate = estimateQuotePrices(rows, mounting, request);
    const breakdown = comparePoland ? {
      preferred_source: "TanieKasetony",
      poland_price_list: {
        label: "Polenliste · TanieKasetony",
        assessment: !poland?.rows[0] ? "no_matching_size_or_variant"
          : execution === "single_sided" ? "double_sided_reference_only" : "matching_list_price",
        pricing_terms: "Netto, ein Stück. Versand ist eine Schätzung je Sendung, Liste ist datiert. Unbekannter Druck bleibt offen.",
        price: poland?.rows[0] ?? null,
      },
      china_comparison: {
        supplier: "Quentin",
        print_price: null,
        print_note: "Druckpreis ist in diesen Trello-Einkaufspositionen nicht separat verifiziert.",
        ...estimate,
      },
    } : undefined;
    return {
      supplier: comparePoland ? "Quentin" : request.supplier,
      family: request.family,
      execution,
      width_cm: request.width_cm,
      height_cm: request.height_cm,
      mounting,
      mountingAssumed: request.mounting === undefined && mounting !== null,
      ...estimate,
      ...(breakdown ? { supplier_comparison: breakdown } : {}),
    };
  } catch {
    throw new GatewayError("quote_lookup_unavailable", "Die NEONTRIP-Preisreferenzen sind gerade nicht erreichbar.", 503, true);
  }
}
