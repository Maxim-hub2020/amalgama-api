import express from "express";
import cors from "cors";
import { createClient } from "@supabase/supabase-js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "15mb" })); // для pdf base64

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const KP_BUCKET = process.env.KP_BUCKET || "kp-files";

if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error("Missing env vars: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}

const supabaseService = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { persistSession: false }
});

const supabaseAnon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: false }
});

// auth middleware: проверяем токен, получаем профиль (company_id, role)
async function requireUser(req, res, next) {
  try {
    const hdr = req.headers.authorization || "";
    const token = hdr.startsWith("Bearer ") ? hdr.slice(7) : null;
    if (!token) return res.status(401).json({ error: "No token" });

    const { data: userData, error: userErr } = await supabaseAnon.auth.getUser(token);
    if (userErr || !userData?.user?.id) return res.status(401).json({ error: "Invalid token" });

    const userId = userData.user.id;

    // профиль читаем через service role (быстрее), но company_id/role берём только из profiles по userId
    const { data: profile, error: profErr } = await supabaseService
      .from("profiles")
      .select("id, company_id, role")
      .eq("id", userId)
      .single();

    if (profErr || !profile?.company_id) {
      return res.status(403).json({ error: "No profile/company bound" });
    }

    req.user = { id: userId, company_id: profile.company_id, role: profile.role };
    next();
  } catch (e) {
    res.status(500).json({ error: "Auth middleware error", details: String(e) });
  }
}

function requireAdmin(req, res, next) {
  if (req.user?.role !== "admin") return res.status(403).json({ error: "Admin only" });
  next();
}

// ============ QUOTES ============

// create quote: auto number per company
app.post("/api/quotes", requireUser, async (req, res) => {
  const { customer = {}, payload = {}, total = 0, status = "new" } = req.body || {};
  const { company_id, id: created_by } = req.user;

  // выдаём следующий номер
  const { data: numData, error: numErr } = await supabaseService
    .rpc("next_quote_number", { p_company_id: company_id });

  if (numErr) return res.status(500).json({ error: "next_quote_number failed", details: numErr });

  const number = Number(numData);

  const { data: inserted, error: insErr } = await supabaseService
    .from("quotes")
    .insert({
      company_id,
      number,
      status,
      customer,
      payload,
      total: Math.round(Number(total) || 0),
      created_by
    })
    .select("id, number, created_at")
    .single();

  if (insErr) return res.status(500).json({ error: "insert quote failed", details: insErr });

  res.json({ ok: true, quote: inserted });
});

// list quotes (search by number or customer name/phone)
app.get("/api/quotes", requireUser, async (req, res) => {
  const { company_id } = req.user;
  const q = String(req.query.search || "").trim();

  let query = supabaseService
    .from("quotes")
    .select("id, number, status, total, customer, created_at, updated_at")
    .eq("company_id", company_id)
    .order("created_at", { ascending: false })
    .limit(100);

  if (q) {
    // поиск по номеру или имени/телефону (customer jsonb)
    const maybeNum = Number(q);
    if (Number.isFinite(maybeNum)) {
      query = query.eq("number", maybeNum);
    } else {
      // простая фильтрация по customer поля
      query = query.or(
        `customer->>name.ilike.%${q}%,customer->>phone.ilike.%${q}%`
      );
    }
  }

  const { data, error } = await query;
  if (error) return res.status(500).json({ error: "list quotes failed", details: error });

  res.json({ ok: true, items: data });
});

// get quote by number
app.get("/api/quotes/:number", requireUser, async (req, res) => {
  const { company_id } = req.user;
  const number = Number(req.params.number);

  const { data, error } = await supabaseService
    .from("quotes")
    .select("*")
    .eq("company_id", company_id)
    .eq("number", number)
    .single();

  if (error) return res.status(404).json({ error: "quote not found", details: error });
  res.json({ ok: true, quote: data });
});

// update quote by number
app.put("/api/quotes/:number", requireUser, async (req, res) => {
  const { company_id } = req.user;
  const number = Number(req.params.number);
  const patch = req.body || {};

  const allowed = {
    status: patch.status,
    customer: patch.customer,
    payload: patch.payload,
    total: Number.isFinite(Number(patch.total)) ? Math.round(Number(patch.total)) : undefined
  };
  // удаляем undefined
  Object.keys(allowed).forEach(k => allowed[k] === undefined && delete allowed[k]);

  const { data, error } = await supabaseService
    .from("quotes")
    .update(allowed)
    .eq("company_id", company_id)
    .eq("number", number)
    .select("*")
    .single();

  if (error) return res.status(500).json({ error: "update failed", details: error });
  res.json({ ok: true, quote: data });
});

// ============ PRICES ============

app.get("/api/prices", requireUser, async (req, res) => {
  const { company_id } = req.user;
  const { data, error } = await supabaseService
    .from("price_items")
    .select("*")
    .eq("company_id", company_id)
    .order("category", { ascending: true })
    .order("title", { ascending: true });

  if (error) return res.status(500).json({ error: "prices failed", details: error });
  res.json({ ok: true, items: data });
});

app.post("/api/prices", requireUser, requireAdmin, async (req, res) => {
  const { company_id } = req.user;
  const item = req.body || {};

  const { data, error } = await supabaseService
    .from("price_items")
    .insert({
      company_id,
      category: item.category,
      key: item.key,
      title: item.title,
      unit: item.unit || "pcs",
      price: Math.round(Number(item.price) || 0),
      meta: item.meta || {},
      is_active: item.is_active !== false
    })
    .select("*")
    .single();

  if (error) return res.status(500).json({ error: "create price failed", details: error });
  res.json({ ok: true, item: data });
});

app.put("/api/prices/:id", requireUser, requireAdmin, async (req, res) => {
  const { company_id } = req.user;
  const id = req.params.id;
  const patch = req.body || {};

  const allowed = {
    title: patch.title,
    unit: patch.unit,
    price: Number.isFinite(Number(patch.price)) ? Math.round(Number(patch.price)) : undefined,
    meta: patch.meta,
    is_active: typeof patch.is_active === "boolean" ? patch.is_active : undefined
  };
  Object.keys(allowed).forEach(k => allowed[k] === undefined && delete allowed[k]);

  const { data, error } = await supabaseService
    .from("price_items")
    .update(allowed)
    .eq("company_id", company_id)
    .eq("id", id)
    .select("*")
    .single();

  if (error) return res.status(500).json({ error: "update price failed", details: error });
  res.json({ ok: true, item: data });
});

// ============ PDF STORAGE ============
// принимает { pdfBase64: "data:application/pdf;base64,...." } или чистый base64
app.post("/api/quotes/:number/pdf", requireUser, async (req, res) => {
  const { company_id } = req.user;
  const number = Number(req.params.number);
  const pdfBase64 = String(req.body?.pdfBase64 || "");
  if (!pdfBase64) return res.status(400).json({ error: "pdfBase64 required" });

  const { data: quote, error: qErr } = await supabaseService
    .from("quotes")
    .select("id")
    .eq("company_id", company_id)
    .eq("number", number)
    .single();

  if (qErr) return res.status(404).json({ error: "quote not found" });

  const clean = pdfBase64.includes("base64,") ? pdfBase64.split("base64,")[1] : pdfBase64;
  const buf = Buffer.from(clean, "base64");

  const path = `${company_id}/${number}/kp.pdf`;

  const { error: upErr } = await supabaseService.storage
    .from(KP_BUCKET)
    .upload(path, buf, { contentType: "application/pdf", upsert: true });

  if (upErr) return res.status(500).json({ error: "upload failed", details: upErr });

  // записываем в quote_files (upsert-like простым insert, можно потом чистить)
  const { data: fileRow, error: fErr } = await supabaseService
    .from("quote_files")
    .insert({
      company_id,
      quote_id: quote.id,
      file_path: path,
      type: "kp_pdf"
    })
    .select("*")
    .single();

  if (fErr) return res.status(500).json({ error: "file row failed", details: fErr });

  res.json({ ok: true, file: fileRow });
});

// получить ссылку на PDF (signed url на 10 минут)
app.get("/api/quotes/:number/pdf", requireUser, async (req, res) => {
  const { company_id } = req.user;
  const number = Number(req.params.number);

  // ищем последний pdf
  const { data: files, error } = await supabaseService
    .from("quote_files")
    .select("file_path, created_at")
    .eq("company_id", company_id)
    .order("created_at", { ascending: false })
    .limit(1);

  if (error || !files?.length) return res.status(404).json({ error: "no pdf" });

  const path = files[0].file_path;
  const { data: signed, error: sErr } = await supabaseService.storage
    .from(KP_BUCKET)
    .createSignedUrl(path, 60 * 10);

  if (sErr) return res.status(500).json({ error: "signed url failed", details: sErr });

  res.json({ ok: true, url: signed.signedUrl });
});

app.get("/health", (req, res) => res.send("ok"));

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log("API listening on", PORT));
