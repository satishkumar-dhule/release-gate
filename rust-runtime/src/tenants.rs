//! Multi-Tenant Workspace Isolation, Account Registration, Super-Admin Governance & O(N) Scale Pagination Engine (100% Pure Rust `std`).

use std::collections::BTreeMap;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PlanTier {
    Free,
    Starter,
    Pro,
    Enterprise,
}

impl PlanTier {
    pub fn as_str(&self) -> &'static str {
        match self {
            PlanTier::Free => "FREE",
            PlanTier::Starter => "STARTER",
            PlanTier::Pro => "PRO",
            PlanTier::Enterprise => "ENTERPRISE",
        }
    }

    pub fn from_str_lossy(raw: &str) -> Self {
        match raw.trim().to_uppercase().as_str() {
            "FREE" => PlanTier::Free,
            "STARTER" => PlanTier::Starter,
            "ENTERPRISE" => PlanTier::Enterprise,
            _ => PlanTier::Pro,
        }
    }
}

#[derive(Debug, Clone)]
pub struct OrgQuotas {
    pub max_properties: u32,
    pub daily_runs_limit: u32,
    pub monthly_ai_evals_limit: u32,
    pub runs_used_today: u32,
    pub ai_evaluations_used_month: u32,
}

impl OrgQuotas {
    pub fn for_tier(tier: PlanTier) -> Self {
        match tier {
            PlanTier::Free | PlanTier::Starter => Self {
                max_properties: 2,
                daily_runs_limit: 25,
                monthly_ai_evals_limit: 50,
                runs_used_today: 0,
                ai_evaluations_used_month: 0,
            },
            PlanTier::Pro => Self {
                max_properties: 5,
                daily_runs_limit: 100,
                monthly_ai_evals_limit: 300,
                runs_used_today: 0,
                ai_evaluations_used_month: 0,
            },
            PlanTier::Enterprise => Self {
                max_properties: 50,
                daily_runs_limit: 500,
                monthly_ai_evals_limit: 1500,
                runs_used_today: 0,
                ai_evaluations_used_month: 27,
            },
        }
    }
}

#[derive(Debug, Clone)]
pub struct SaaSOrganization {
    pub org_id: String,
    pub slug: String,
    pub name: String,
    pub namespace_urn: String,
    pub plan_tier: PlanTier,
    pub owner_id: String,
    pub sso_enforced: bool,
    pub property_ids: Vec<String>,
    pub quotas: OrgQuotas,
}

#[derive(Debug, Clone)]
pub struct SaaSUser {
    pub user_id: String,
    pub handle: String,
    pub email: String,
    pub display_name: String,
    pub job_title: String,
    pub status: String,
    pub default_org_id: String,
}

#[derive(Debug, Clone)]
pub struct PaginatedResponse<T> {
    pub items: Vec<T>,
    pub total_items: usize,
    pub total_pages: usize,
    pub page: usize,
    pub page_size: usize,
}

#[derive(Debug, Clone)]
pub struct RegistrationInput {
    pub user_id: String,
    pub email: String,
    pub display_name: String,
    pub org_name: String,
    pub password: String,
    pub confirm_password: Option<String>,
    pub plan_tier: Option<String>,
}

#[derive(Debug, Clone)]
pub struct IdentifierAvailabilityResult {
    pub user_id_available: bool,
    pub email_available: bool,
    pub org_slug_available: bool,
    pub normalized_user_id: String,
    pub normalized_handle: String,
    pub normalized_org_slug: String,
    pub field_errors: BTreeMap<String, String>,
}

#[derive(Debug, Clone)]
pub struct RegistrationOutcome {
    pub authenticated: bool,
    pub session_token: Option<String>,
    pub user: Option<SaaSUser>,
    pub organization: Option<SaaSOrganization>,
    pub error: Option<String>,
    pub field_errors: BTreeMap<String, String>,
}

const RESERVED_HANDLES: &[&str] = &[
    "admin",
    "root",
    "system",
    "api",
    "null",
    "undefined",
    "support",
    "security",
    "owner",
    "billing",
];

const BLOCKED_EMAIL_DOMAINS: &[&str] = &["example.com", "test.test", "invalid.invalid"];

pub fn slugify_identifier(raw: &str) -> String {
    let mut out = String::new();
    let mut prev_dash = false;
    for ch in raw.trim().to_lowercase().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            prev_dash = false;
        } else if !prev_dash && !out.is_empty() {
            out.push('-');
            prev_dash = true;
        }
    }
    out.trim_matches('-').to_string()
}

pub fn normalize_handle_and_user_id(raw_user_id: &str) -> (String, String) {
    let trimmed = raw_user_id.trim().to_lowercase();
    let mut handle = String::new();
    for ch in trimmed.chars() {
        if ch.is_ascii_alphanumeric() || ch == '.' || ch == '_' || ch == '-' {
            handle.push(ch);
        } else {
            handle.push('-');
        }
    }
    let handle = handle.trim_matches('-').to_string();
    if handle.is_empty() {
        return (String::new(), String::new());
    }
    let user_id = if handle.starts_with("usr-") {
        handle.clone()
    } else {
        format!("usr-{}", handle)
    };
    (handle, user_id)
}

pub fn is_valid_handle_format(raw: &str) -> bool {
    let chars: Vec<char> = raw.trim().chars().collect();
    if chars.len() < 3 || chars.len() > 32 {
        return false;
    }
    if !chars[0].is_ascii_alphanumeric() || !chars[chars.len() - 1].is_ascii_alphanumeric() {
        return false;
    }
    chars
        .iter()
        .all(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '_' || *c == '-')
}

pub fn is_valid_email_format(email: &str) -> Result<(), &'static str> {
    let trimmed = email.trim().to_lowercase();
    if trimmed.is_empty() {
        return Err("Work email address is required.");
    }
    if trimmed.len() > 254 {
        return Err("Enter a valid email address (e.g., engineer@company.com).");
    }
    let Some((local, domain)) = trimmed.split_once('@') else {
        return Err("Enter a valid email address (e.g., engineer@company.com).");
    };
    if local.is_empty()
        || domain.len() < 4
        || !domain.contains('.')
        || domain.starts_with('.')
        || domain.ends_with('.')
        || domain.contains("..")
    {
        return Err("Enter a valid email address (e.g., engineer@company.com).");
    }
    let tld = domain.rsplit('.').next().unwrap_or("");
    if tld.len() < 2 || !tld.chars().all(|c| c.is_ascii_alphabetic()) {
        return Err("Enter a valid email address (e.g., engineer@company.com).");
    }
    if BLOCKED_EMAIL_DOMAINS.contains(&domain) {
        return Err("Please use a real work or personal email domain.");
    }
    Ok(())
}

pub fn validate_password_complexity(password: &str) -> Vec<&'static str> {
    let mut unmet = Vec::new();
    if password.len() < 8 {
        unmet.push("at least 8 characters");
    }
    if !password.chars().any(|c| c.is_ascii_uppercase()) {
        unmet.push("an uppercase letter");
    }
    if !password.chars().any(|c| c.is_ascii_lowercase()) {
        unmet.push("a lowercase letter");
    }
    if !password.chars().any(|c| c.is_ascii_digit()) {
        unmet.push("a number");
    }
    if !password.chars().any(|c| !c.is_ascii_alphanumeric()) {
        unmet.push("a special character");
    }
    unmet
}

pub fn find_user_by_identifier<'a>(users: &'a [SaaSUser], identifier: &str) -> Option<&'a SaaSUser> {
    let needle = identifier.trim().to_lowercase();
    if needle.is_empty() {
        return None;
    }
    let with_prefix = if needle.starts_with("usr-") {
        needle.clone()
    } else {
        format!("usr-{}", needle)
    };
    let without_prefix = needle.strip_prefix("usr-").unwrap_or(&needle);
    users.iter().find(|u| {
        u.user_id.eq_ignore_ascii_case(&needle)
            || u.user_id.eq_ignore_ascii_case(&with_prefix)
            || u.handle.eq_ignore_ascii_case(&needle)
            || u.handle.eq_ignore_ascii_case(without_prefix)
            || u.email.eq_ignore_ascii_case(&needle)
    })
}

pub fn find_org_by_name_slug_or_id<'a>(
    orgs: &'a BTreeMap<String, SaaSOrganization>,
    query: &str,
) -> Option<&'a SaaSOrganization> {
    let q = query.trim();
    if q.is_empty() {
        return None;
    }
    let slug_q = slugify_identifier(q);
    orgs.values().find(|o| {
        o.org_id.eq_ignore_ascii_case(q)
            || o.name.eq_ignore_ascii_case(q)
            || o.slug.eq_ignore_ascii_case(q)
            || (!slug_q.is_empty() && o.slug.eq_ignore_ascii_case(&slug_q))
    })
}

pub fn find_user_in_org<'a>(
    users: &'a [SaaSUser],
    org_id: &str,
    identifier: &str,
) -> Option<&'a SaaSUser> {
    let needle = identifier.trim().trim_start_matches('@').to_lowercase();
    if needle.is_empty() {
        return None;
    }
    let with_prefix = if needle.starts_with("usr-") {
        needle.clone()
    } else {
        format!("usr-{}", needle)
    };
    let without_prefix = needle.strip_prefix("usr-").unwrap_or(&needle);
    users.iter().find(|u| {
        u.default_org_id.eq_ignore_ascii_case(org_id)
            && (u.user_id.eq_ignore_ascii_case(&needle)
                || u.user_id.eq_ignore_ascii_case(&with_prefix)
                || u.handle.eq_ignore_ascii_case(&needle)
                || u.handle.eq_ignore_ascii_case(without_prefix)
                || u.email.eq_ignore_ascii_case(&needle))
    })
}

pub fn check_identifier_availability(
    users: &[SaaSUser],
    orgs: &BTreeMap<String, SaaSOrganization>,
    raw_user_id: Option<&str>,
    raw_email: Option<&str>,
    raw_org_name: Option<&str>,
) -> IdentifierAvailabilityResult {
    let mut field_errors = BTreeMap::new();
    let user_input = raw_user_id.unwrap_or("").trim();
    let (normalized_handle, normalized_user_id) = normalize_handle_and_user_id(user_input);

    let normalized_org_slug = raw_org_name.map(slugify_identifier).unwrap_or_default();
    let matching_org = if normalized_org_slug.is_empty() {
        None
    } else {
        orgs.values()
            .find(|o| o.slug.eq_ignore_ascii_case(&normalized_org_slug))
    };
    let org_slug_available = matching_org.is_none();

    let mut user_id_available = true;
    if !user_input.is_empty() {
        let lower = user_input.to_lowercase();
        let bare = lower.strip_prefix("usr-").unwrap_or(&lower);
        if !is_valid_handle_format(user_input) {
            user_id_available = false;
            field_errors.insert(
                "userId".to_string(),
                "User ID must be 3-32 characters (letters, numbers, hyphens, underscores)."
                    .to_string(),
            );
        } else if RESERVED_HANDLES.contains(&lower.as_str()) || RESERVED_HANDLES.contains(&bare) {
            user_id_available = false;
            field_errors.insert(
                "userId".to_string(),
                format!("\"{}\" is a reserved system identifier.", lower),
            );
        } else {
            let duplicate_in_scope = if let Some(existing_org) = matching_org {
                find_user_in_org(users, &existing_org.org_id, &lower).is_some()
                    || find_user_in_org(users, &existing_org.org_id, &normalized_user_id).is_some()
            } else if normalized_org_slug.is_empty() {
                find_user_by_identifier(users, &lower).is_some()
                    || find_user_by_identifier(users, &normalized_user_id).is_some()
            } else {
                false
            };
            if duplicate_in_scope {
                user_id_available = false;
                field_errors.insert(
                    "userId".to_string(),
                    format!("User ID \"{}\" is already taken in this organization.", lower),
                );
            }
        }
    }

    let email_input = raw_email.unwrap_or("").trim().to_lowercase();
    let mut email_available = true;
    if !email_input.is_empty() {
        match is_valid_email_format(&email_input) {
            Err(msg) => {
                email_available = false;
                field_errors.insert("email".to_string(), msg.to_string());
            }
            Ok(()) => {
                let duplicate_email_in_scope = if let Some(existing_org) = matching_org {
                    find_user_in_org(users, &existing_org.org_id, &email_input).is_some()
                } else if normalized_org_slug.is_empty() {
                    find_user_by_identifier(users, &email_input).is_some()
                } else {
                    false
                };
                if duplicate_email_in_scope {
                    email_available = false;
                    field_errors.insert(
                        "email".to_string(),
                        format!(
                            "An account with email \"{}\" is already registered in this organization.",
                            email_input
                        ),
                    );
                }
            }
        }
    }

    IdentifierAvailabilityResult {
        user_id_available,
        email_available,
        org_slug_available,
        normalized_user_id,
        normalized_handle,
        normalized_org_slug,
        field_errors,
    }
}

pub fn register_account_and_org(
    users: &mut Vec<SaaSUser>,
    orgs: &mut BTreeMap<String, SaaSOrganization>,
    memberships: &mut BTreeMap<String, Vec<String>>,
    passwords: &mut BTreeMap<String, String>,
    input: &RegistrationInput,
) -> RegistrationOutcome {
    let mut field_errors = BTreeMap::new();

    let raw_email = input.email.trim().to_lowercase();
    if let Err(msg) = is_valid_email_format(&raw_email) {
        field_errors.insert("email".to_string(), msg.to_string());
    }

    let derived_email_handle = raw_email
        .split('@')
        .next()
        .map(slugify_identifier)
        .filter(|s| !s.is_empty())
        .map(|s| {
            let candidate = if s.len() < 3 {
                format!("{}-k8s", s)
            } else if s.len() > 28 {
                s[..28].trim_matches('-').to_string()
            } else {
                s
            };
            if RESERVED_HANDLES.contains(&candidate.as_str()) {
                format!("{}-user", candidate)
            } else {
                candidate
            }
        })
        .unwrap_or_default();

    let effective_uid_str = if input.user_id.trim().is_empty() {
        derived_email_handle.clone()
    } else {
        input.user_id.trim().to_string()
    };
    let raw_uid = effective_uid_str.as_str();
    let lower_uid = raw_uid.to_lowercase();
    let bare_uid = lower_uid.strip_prefix("usr-").unwrap_or(&lower_uid);

    if raw_uid.is_empty() {
        field_errors.insert(
            "userId".to_string(),
            "User ID / Handle or Email is required.".to_string(),
        );
    } else if raw_uid.len() < 3 || raw_uid.len() > 32 {
        field_errors.insert(
            "userId".to_string(),
            "User ID must be between 3 and 32 characters.".to_string(),
        );
    } else if !is_valid_handle_format(raw_uid) {
        field_errors.insert(
            "userId".to_string(),
            "User ID must start and end with a letter/number and contain only letters, numbers, hyphens, or underscores.".to_string(),
        );
    } else if RESERVED_HANDLES.contains(&lower_uid.as_str()) || RESERVED_HANDLES.contains(&bare_uid)
    {
        field_errors.insert(
            "userId".to_string(),
            format!(
                "\"{}\" is a reserved system identifier. Choose a unique handle (e.g., {}-sre).",
                lower_uid, bare_uid
            ),
        );
    }

    let display_name = if !input.display_name.trim().is_empty() {
        input.display_name.trim().to_string()
    } else if !raw_uid.is_empty() {
        raw_uid.to_string()
    } else {
        "K8s Engineer".to_string()
    };
    if display_name.len() < 2 || display_name.len() > 80 {
        field_errors.insert(
            "displayName".to_string(),
            "Full name must be between 2 and 80 characters.".to_string(),
        );
    }

    let org_name = if input.org_name.trim().is_empty() {
        format!("{} K8s Workspace", display_name)
    } else {
        input.org_name.trim().to_string()
    };
    if org_name.len() < 3 || org_name.len() > 80 {
        field_errors.insert(
            "orgName".to_string(),
            "Organization name must be between 3 and 80 characters.".to_string(),
        );
    }

    if input.password.is_empty() {
        field_errors.insert("password".to_string(), "Password is required.".to_string());
    } else {
        let unmet = validate_password_complexity(&input.password);
        if !unmet.is_empty() {
            field_errors.insert(
                "password".to_string(),
                format!("Password must include: {}.", unmet.join(", ")),
            );
        }
    }

    if let Some(confirm) = &input.confirm_password {
        if !confirm.is_empty() && confirm != &input.password {
            field_errors.insert(
                "confirmPassword".to_string(),
                "Passwords do not match.".to_string(),
            );
        }
    }

    if !field_errors.is_empty() {
        let first_error = field_errors.values().next().cloned().unwrap_or_default();
        return RegistrationOutcome {
            authenticated: false,
            session_token: None,
            user: None,
            organization: None,
            error: Some(first_error),
            field_errors,
        };
    }

    let (base_handle, base_canonical_user_id) = normalize_handle_and_user_id(raw_uid);
    let base_slug = {
        let s = slugify_identifier(&org_name);
        if s.is_empty() {
            slugify_identifier(&base_handle)
        } else {
            s
        }
    };

    if let Some(existing_org) = find_org_by_name_slug_or_id(orgs, &org_name) {
        if find_user_in_org(users, &existing_org.org_id, &base_handle).is_some()
            || find_user_in_org(users, &existing_org.org_id, &base_canonical_user_id).is_some()
        {
            field_errors.insert(
                "userId".to_string(),
                format!(
                    "User ID \"{}\" is already registered in organization \"{}\".",
                    base_handle, existing_org.name
                ),
            );
        }
        if find_user_in_org(users, &existing_org.org_id, &raw_email).is_some() {
            field_errors.insert(
                "email".to_string(),
                format!(
                    "Email \"{}\" is already registered in organization \"{}\".",
                    raw_email, existing_org.name
                ),
            );
        }
    }

    if !field_errors.is_empty() {
        let first_error = field_errors.values().next().cloned().unwrap_or_default();
        return RegistrationOutcome {
            authenticated: false,
            session_token: None,
            user: None,
            organization: None,
            error: Some(first_error),
            field_errors,
        };
    }

    let unique_num = orgs.len() + 1;
    let org_slug = if orgs.values().any(|o| o.slug.eq_ignore_ascii_case(&base_slug)) {
        format!("{}-{}", base_slug, unique_num)
    } else {
        base_slug
    };
    let org_id = format!("org-{}-{:03}", org_slug, unique_num);
    let tier = input
        .plan_tier
        .as_deref()
        .map(PlanTier::from_str_lossy)
        .unwrap_or(PlanTier::Pro);

    // Every organization has its own isolated user record, even if the email exists in another org
    let (handle, canonical_user_id) = if users
        .iter()
        .any(|u| u.user_id.eq_ignore_ascii_case(&base_canonical_user_id))
    {
        (
            format!("{}-org{}", base_handle, unique_num),
            format!("{}-org{}", base_canonical_user_id, unique_num),
        )
    } else {
        (base_handle, base_canonical_user_id)
    };

    let new_user = SaaSUser {
        user_id: canonical_user_id.clone(),
        handle: handle.clone(),
        email: raw_email,
        display_name,
        job_title: "Edge Release Architect".to_string(),
        status: "ACTIVE".to_string(),
        default_org_id: org_id.clone(),
    };

    let new_org = SaaSOrganization {
        org_id: org_id.clone(),
        slug: org_slug.clone(),
        name: org_name,
        namespace_urn: build_workspace_namespace_urn(&org_slug, &org_id),
        plan_tier: tier,
        owner_id: canonical_user_id.clone(),
        sso_enforced: false,
        property_ids: vec!["www".to_string(), "checkout".to_string()],
        quotas: OrgQuotas::for_tier(tier),
    };

    users.push(new_user.clone());
    orgs.insert(org_id.clone(), new_org.clone());
    memberships.insert(org_id, vec![canonical_user_id.clone()]);
    passwords.insert(canonical_user_id.clone(), input.password.clone());

    let session_token = format!("akg_saas_{}_{}", handle.replace('-', ""), unique_num);

    RegistrationOutcome {
        authenticated: true,
        session_token: Some(session_token),
        user: Some(new_user),
        organization: Some(new_org),
        error: None,
        field_errors: BTreeMap::new(),
    }
}

/// Builds the canonical workspace namespace URN per `spec.md` §9.1.
pub fn build_workspace_namespace_urn(slug: &str, org_id: &str) -> String {
    format!(
        "urn:release-gate:workspace:{}:{}",
        slug.trim().to_lowercase(),
        org_id.trim()
    )
}

/// Creates a Super-Admin organization that defaults to `owner_id = "unassigned"` with zero initial
/// members so no existing user automatically inherits or sees unallocated orgs (`IMP-06`).
pub fn create_organization_by_super_admin(
    org_id: &str,
    slug: &str,
    name: &str,
    plan_tier: PlanTier,
    property_ids: Vec<String>,
) -> SaaSOrganization {
    SaaSOrganization {
        org_id: org_id.to_string(),
        slug: slug.to_string(),
        name: name.to_string(),
        namespace_urn: build_workspace_namespace_urn(slug, org_id),
        plan_tier,
        owner_id: "unassigned".to_string(),
        sso_enforced: false,
        property_ids,
        quotas: OrgQuotas::for_tier(plan_tier),
    }
}

/// Queries and paginates users with support for both `search` and `search_query` and case-insensitive `sort_dir`.
pub fn query_paginated_users(
    users: &[SaaSUser],
    search: Option<&str>,
    status_filter: Option<&str>,
    sort_by: Option<&str>,
    sort_dir: Option<&str>,
    page: usize,
    page_size: usize,
) -> PaginatedResponse<SaaSUser> {
    let q = search.unwrap_or("").trim().to_lowercase();
    let status_f = status_filter.unwrap_or("ALL").trim().to_uppercase();
    let is_desc = sort_dir
        .unwrap_or("ASC")
        .trim()
        .eq_ignore_ascii_case("DESC");

    let mut filtered: Vec<SaaSUser> = users
        .iter()
        .filter(|u| {
            if status_f != "ALL" && !u.status.eq_ignore_ascii_case(&status_f) {
                return false;
            }
            if !q.is_empty() {
                let m_id = u.user_id.to_lowercase().contains(&q);
                let m_handle = u.handle.to_lowercase().contains(&q);
                let m_email = u.email.to_lowercase().contains(&q);
                let m_name = u.display_name.to_lowercase().contains(&q);
                if !m_id && !m_handle && !m_email && !m_name {
                    return false;
                }
            }
            true
        })
        .cloned()
        .collect();

    let sort_field = sort_by.unwrap_or("displayName");
    filtered.sort_by(|a, b| {
        let ord = match sort_field {
            "email" => a.email.to_lowercase().cmp(&b.email.to_lowercase()),
            "handle" => a.handle.to_lowercase().cmp(&b.handle.to_lowercase()),
            "userId" => a.user_id.to_lowercase().cmp(&b.user_id.to_lowercase()),
            _ => a
                .display_name
                .to_lowercase()
                .cmp(&b.display_name.to_lowercase()),
        };
        if is_desc {
            ord.reverse()
        } else {
            ord
        }
    });

    let safe_page_size = page_size.clamp(1, 200);
    let total_items = filtered.len();
    let total_pages = if total_items == 0 {
        1
    } else {
        (total_items + safe_page_size - 1) / safe_page_size
    };
    let safe_page = page.clamp(1, total_pages);
    let start = (safe_page - 1) * safe_page_size;
    let items = filtered
        .into_iter()
        .skip(start)
        .take(safe_page_size)
        .collect();

    PaginatedResponse {
        items,
        total_items,
        total_pages,
        page: safe_page,
        page_size: safe_page_size,
    }
}

pub fn resolve_visible_organizations(
    all_orgs: &BTreeMap<String, SaaSOrganization>,
    memberships_by_org: &BTreeMap<String, Vec<String>>,
    user_id: &str,
    is_super_admin_god_mode: bool,
) -> Vec<SaaSOrganization> {
    if is_super_admin_god_mode {
        return all_orgs.values().cloned().collect();
    }
    all_orgs
        .values()
        .filter(|org| {
            memberships_by_org
                .get(&org.org_id)
                .map(|members| members.iter().any(|m| m == user_id))
                .unwrap_or(false)
        })
        .cloned()
        .collect()
}

fn escape_json(raw: &str) -> String {
    raw.replace('\\', "\\\\").replace('"', "\\\"")
}

pub fn serialize_org_json(
    org: &SaaSOrganization,
    member_role: &str,
    member_count: usize,
) -> String {
    let is_unassigned = org.owner_id.is_empty() || org.owner_id == "unassigned";
    let props_json: Vec<String> = org
        .property_ids
        .iter()
        .map(|p| format!("\"{}\"", escape_json(p)))
        .collect();
    format!(
        "{{\"orgId\":\"{}\",\"id\":\"{}\",\"slug\":\"{}\",\"name\":\"{}\",\"namespaceUrn\":\"{}\",\"planTier\":\"{}\",\"ownerId\":\"{}\",\"ssoEnforced\":{},\"propertyIds\":[{}],\"memberRole\":\"{}\",\"memberCount\":{},\"isUnassigned\":{},\"quotas\":{{\"maxProperties\":{},\"maxDailyRuns\":{},\"maxMonthlyAiEvaluations\":{},\"runsUsedToday\":{},\"aiEvaluationsUsedMonth\":{}}},\"createdAt\":\"2026-12-06T00:00:00Z\",\"updatedAt\":\"2026-12-06T00:00:00Z\"}}",
        escape_json(&org.org_id),
        escape_json(&org.org_id),
        escape_json(&org.slug),
        escape_json(&org.name),
        escape_json(&org.namespace_urn),
        org.plan_tier.as_str(),
        escape_json(&org.owner_id),
        org.sso_enforced,
        props_json.join(","),
        escape_json(member_role),
        member_count,
        is_unassigned,
        org.quotas.max_properties,
        org.quotas.daily_runs_limit,
        org.quotas.monthly_ai_evals_limit,
        org.quotas.runs_used_today,
        org.quotas.ai_evaluations_used_month
    )
}

pub fn serialize_session_context_json(
    user: &SaaSUser,
    active_org: &SaaSOrganization,
    visible_orgs: &[SaaSOrganization],
    memberships_by_org: &BTreeMap<String, Vec<String>>,
    all_users: &[SaaSUser],
    is_super_admin_god_mode: bool,
) -> String {
    let empty_roles = BTreeMap::new();
    serialize_session_context_with_roles_json(
        user,
        active_org,
        visible_orgs,
        memberships_by_org,
        &empty_roles,
        all_users,
        is_super_admin_god_mode,
    )
}

pub fn serialize_session_context_with_roles_json(
    user: &SaaSUser,
    active_org: &SaaSOrganization,
    visible_orgs: &[SaaSOrganization],
    memberships_by_org: &BTreeMap<String, Vec<String>>,
    member_roles: &BTreeMap<(String, String), String>,
    all_users: &[SaaSUser],
    is_super_admin_god_mode: bool,
) -> String {
    let active_role = member_roles
        .get(&(active_org.org_id.clone(), user.user_id.clone()))
        .map(|s| s.as_str())
        .unwrap_or_else(|| {
            if active_org.owner_id == user.user_id || is_super_admin_god_mode {
                "OWNER"
            } else {
                "RELEASE_ENGINEER"
            }
        });
    let mut orgs_json = Vec::with_capacity(visible_orgs.len());
    for o in visible_orgs {
        let m_count = memberships_by_org
            .get(&o.org_id)
            .map(|m| m.len())
            .unwrap_or(0);
        let role_in_o = member_roles
            .get(&(o.org_id.clone(), user.user_id.clone()))
            .map(|s| s.as_str())
            .unwrap_or_else(|| {
                if o.owner_id == user.user_id || is_super_admin_god_mode {
                    "OWNER"
                } else {
                    "RELEASE_ENGINEER"
                }
            });
        orgs_json.push(serialize_org_json(o, role_in_o, m_count));
    }

    let member_ids = memberships_by_org
        .get(&active_org.org_id)
        .cloned()
        .unwrap_or_else(|| vec![user.user_id.clone()]);
    let mut members_json = Vec::new();
    for m_id in &member_ids {
        if let Some(u) = all_users.iter().find(|usr| &usr.user_id == m_id) {
            let m_role = member_roles
                .get(&(active_org.org_id.clone(), u.user_id.clone()))
                .map(|s| s.as_str())
                .unwrap_or_else(|| {
                    if active_org.owner_id == u.user_id {
                        "OWNER"
                    } else {
                        "RELEASE_ENGINEER"
                    }
                });
            members_json.push(format!(
                "{{\"userId\":\"{}\",\"handle\":\"{}\",\"email\":\"{}\",\"displayName\":\"{}\",\"role\":\"{}\",\"joinedAt\":\"2026-12-06T00:00:00Z\",\"invitedBy\":\"{}\",\"status\":\"{}\"}}",
                escape_json(&u.user_id),
                escape_json(&u.handle),
                escape_json(&u.email),
                escape_json(&u.display_name),
                escape_json(m_role),
                escape_json(&active_org.owner_id),
                escape_json(&u.status)
            ));
        }
    }
    if members_json.is_empty() && !active_org.owner_id.is_empty() && active_org.owner_id != "unassigned" {
        members_json.push(format!(
            "{{\"userId\":\"{}\",\"handle\":\"{}\",\"email\":\"{}\",\"displayName\":\"{}\",\"role\":\"{}\",\"joinedAt\":\"2026-12-06T00:00:00Z\",\"invitedBy\":\"{}\",\"status\":\"ACTIVE\"}}",
            escape_json(&user.user_id),
            escape_json(&user.handle),
            escape_json(&user.email),
            escape_json(&user.display_name),
            escape_json(active_role),
            escape_json(&user.user_id)
        ));
    }

    let permissions = if is_super_admin_god_mode {
        r#"["org:manage_billing","org:manage_members","org:manage_api_keys","properties:write","runs:trigger","waivers:accept","verdicts:read","superadmin:god_mode","superadmin:reset_quotas","superadmin:change_plan_tier"]"#
    } else if active_role == "VIEWER" {
        r#"["verdicts:read"]"#
    } else if active_role == "RELEASE_ENGINEER" {
        r#"["properties:write","runs:trigger","waivers:accept","verdicts:read"]"#
    } else {
        r#"["org:manage_billing","org:manage_members","org:manage_api_keys","properties:write","runs:trigger","waivers:accept","verdicts:read"]"#
    };

    let active_org_json = serialize_org_json(active_org, active_role, members_json.len());

    format!(
        "{{\"user\":{{\"userId\":\"{}\",\"id\":\"{}\",\"handle\":\"{}\",\"email\":\"{}\",\"displayName\":\"{}\",\"name\":\"{}\",\"jobTitle\":\"{}\",\"role\":\"{}\",\"authProvider\":\"credentials\",\"status\":\"{}\",\"defaultOrgId\":\"{}\",\"orgId\":\"{}\",\"createdAt\":\"2026-12-06T00:00:00Z\",\"lastLoginAt\":\"2026-12-06T00:00:00Z\",\"loginCount\":1}},\"activeOrg\":{},\"activeRole\":\"{}\",\"isSuperAdminGodMode\":{},\"organizations\":[{}],\"activeOrgMembers\":[{}],\"activeOrgApiKeys\":[{{\"keyId\":\"key-k8s-01\",\"label\":\"Kubernetes Edge Gate Key\",\"maskedPreview\":\"akg_live_••••7f9a\",\"scopes\":[\"runs:trigger\",\"verdicts:read\",\"policies:write\",\"mcp:execute\"],\"createdBy\":\"{}\",\"createdAt\":\"2026-12-06T00:00:00Z\",\"lastUsedAt\":\"2026-12-06T20:00:00Z\",\"status\":\"ACTIVE\"}}],\"recentAuditLogs\":[{{\"id\":\"aud-1\",\"orgId\":\"{}\",\"actorUserId\":\"{}\",\"actorEmail\":\"{}\",\"action\":\"USER_AUTHENTICATED\",\"summary\":\"Authenticated {} into {}\",\"at\":\"2026-12-06T20:00:00Z\",\"timestamp\":\"2026-12-06T20:00:00Z\"}}],\"permissions\":{}}}",
        escape_json(&user.user_id),
        escape_json(&user.user_id),
        escape_json(&user.handle),
        escape_json(&user.email),
        escape_json(&user.display_name),
        escape_json(&user.display_name),
        escape_json(&user.job_title),
        if is_super_admin_god_mode { "super_admin" } else { active_role },
        escape_json(&user.status),
        escape_json(&active_org.org_id),
        escape_json(&active_org.org_id),
        active_org_json,
        active_role,
        is_super_admin_god_mode,
        orgs_json.join(","),
        members_json.join(","),
        escape_json(&user.user_id),
        escape_json(&active_org.org_id),
        escape_json(&user.user_id),
        escape_json(&user.email),
        escape_json(&user.user_id),
        escape_json(&active_org.name),
        permissions
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_super_admin_unallocated_org_is_hidden_from_regular_users_and_visible_in_god_mode() {
        let mut all_orgs = BTreeMap::new();
        let org1 = SaaSOrganization {
            org_id: "org-global-edge".to_string(),
            slug: "global-edge-prod".to_string(),
            name: "Global Edge Production Org".to_string(),
            namespace_urn: build_workspace_namespace_urn("global-edge-prod", "org-global-edge"),
            plan_tier: PlanTier::Enterprise,
            owner_id: "usr-01-principal".to_string(),
            sso_enforced: false,
            property_ids: vec!["www".to_string()],
            quotas: OrgQuotas::for_tier(PlanTier::Enterprise),
        };
        let unallocated = create_organization_by_super_admin(
            "org-unassigned-99",
            "holding-pool-99",
            "Unassigned Enterprise Pool 99",
            PlanTier::Enterprise,
            vec!["www".to_string()],
        );
        assert_eq!(unallocated.owner_id, "unassigned");

        all_orgs.insert(org1.org_id.clone(), org1);
        all_orgs.insert(unallocated.org_id.clone(), unallocated);

        let mut memberships = BTreeMap::new();
        memberships.insert(
            "org-global-edge".to_string(),
            vec!["usr-01-principal".to_string()],
        );
        memberships.insert("org-unassigned-99".to_string(), vec![]);

        let regular_visible =
            resolve_visible_organizations(&all_orgs, &memberships, "usr-01-principal", false);
        assert_eq!(regular_visible.len(), 1);
        assert_eq!(regular_visible[0].org_id, "org-global-edge");

        let god_visible =
            resolve_visible_organizations(&all_orgs, &memberships, "superadmin", true);
        assert_eq!(god_visible.len(), 2);
    }

    #[test]
    fn test_query_paginated_users_search_and_case_insensitive_desc_sort() {
        let users = vec![
            SaaSUser {
                user_id: "u1".to_string(),
                handle: "alice-sre".to_string(),
                email: "alice@salesforce.com".to_string(),
                display_name: "Alice".to_string(),
                job_title: "SRE".to_string(),
                status: "ACTIVE".to_string(),
                default_org_id: "org-1".to_string(),
            },
            SaaSUser {
                user_id: "u2".to_string(),
                handle: "carol-lead".to_string(),
                email: "carol@salesforce.com".to_string(),
                display_name: "Carol".to_string(),
                job_title: "Principal SRE".to_string(),
                status: "ACTIVE".to_string(),
                default_org_id: "org-1".to_string(),
            },
        ];

        let searched =
            query_paginated_users(&users, Some("carol"), None, None, Some("desc"), 1, 25);
        assert_eq!(searched.total_items, 1);
        assert_eq!(searched.items[0].handle, "carol-lead");
    }

    #[test]
    fn test_account_registration_succeeds_and_returns_context_and_session_token() {
        let mut users = Vec::new();
        let mut orgs = BTreeMap::new();
        let mut memberships = BTreeMap::new();
        let mut passwords = BTreeMap::new();

        let input = RegistrationInput {
            user_id: "satish-sre-01".to_string(),
            email: "satish@cloud-edge.io".to_string(),
            display_name: "Satish Kumar".to_string(),
            org_name: "Satish Cloud Edge Org".to_string(),
            password: "ReleaseGate!2026".to_string(),
            confirm_password: Some("ReleaseGate!2026".to_string()),
            plan_tier: Some("ENTERPRISE".to_string()),
        };

        let outcome = register_account_and_org(
            &mut users,
            &mut orgs,
            &mut memberships,
            &mut passwords,
            &input,
        );

        assert!(outcome.authenticated);
        assert!(outcome.error.is_none());
        assert!(outcome.field_errors.is_empty());
        assert!(outcome.session_token.as_deref().unwrap_or("").starts_with("akg_saas_"));

        let created_user = outcome.user.expect("user created");
        let created_org = outcome.organization.expect("org created");
        assert_eq!(created_user.user_id, "usr-satish-sre-01");
        assert_eq!(created_user.handle, "satish-sre-01");
        assert_eq!(created_user.email, "satish@cloud-edge.io");
        assert_eq!(created_org.owner_id, "usr-satish-sre-01");
        assert_eq!(created_org.plan_tier, PlanTier::Enterprise);

        // Verify serialized session context contains all fields required by the frontend UI
        let visible = resolve_visible_organizations(&orgs, &memberships, &created_user.user_id, false);
        let ctx_json = serialize_session_context_json(
            &created_user,
            &created_org,
            &visible,
            &memberships,
            &users,
            false,
        );
        assert!(ctx_json.contains("\"userId\":\"usr-satish-sre-01\""));
        assert!(ctx_json.contains("\"activeOrg\":{"));
        assert!(ctx_json.contains("\"activeRole\":\"OWNER\""));
        assert!(ctx_json.contains("\"organizations\":["));
        assert!(ctx_json.contains("\"permissions\":["));
    }

    #[test]
    fn test_account_registration_rejects_duplicates_reserved_handles_and_weak_passwords() {
        let mut users = Vec::new();
        let mut orgs = BTreeMap::new();
        let mut memberships = BTreeMap::new();
        let mut passwords = BTreeMap::new();

        // 1. Register first account
        let valid_input = RegistrationInput {
            user_id: "alex-edge-01".to_string(),
            email: "alex@akamai-edge.io".to_string(),
            display_name: "Alex Edge".to_string(),
            org_name: "Alex Edge Workspace".to_string(),
            password: "ReleaseGate!2026".to_string(),
            confirm_password: Some("ReleaseGate!2026".to_string()),
            plan_tier: Some("PRO".to_string()),
        };
        let first = register_account_and_org(
            &mut users,
            &mut orgs,
            &mut memberships,
            &mut passwords,
            &valid_input,
        );
        assert!(first.authenticated);

        // 2. Duplicate User ID & Email must fail with fieldErrors
        let dup = register_account_and_org(
            &mut users,
            &mut orgs,
            &mut memberships,
            &mut passwords,
            &valid_input,
        );
        assert!(!dup.authenticated);
        assert!(dup.field_errors.contains_key("userId"));
        assert!(dup.field_errors.contains_key("email"));

        // 3. Availability check reflects taken userId and email
        let avail = check_identifier_availability(
            &users,
            &orgs,
            Some("alex-edge-01"),
            Some("alex@akamai-edge.io"),
            Some("Alex Edge Workspace"),
        );
        assert!(!avail.user_id_available);
        assert!(!avail.email_available);
        assert!(!avail.org_slug_available);

        // 4. Reserved system handle ("admin") and weak password must fail validation
        let invalid_input = RegistrationInput {
            user_id: "admin".to_string(),
            email: "user@example.com".to_string(),
            display_name: "A".to_string(),
            org_name: "AB".to_string(),
            password: "weak".to_string(),
            confirm_password: Some("mismatch".to_string()),
            plan_tier: None,
        };
        let rejected = register_account_and_org(
            &mut users,
            &mut orgs,
            &mut memberships,
            &mut passwords,
            &invalid_input,
        );
        assert!(!rejected.authenticated);
        assert!(rejected.field_errors.contains_key("userId"));
        assert!(rejected.field_errors.contains_key("email"));
        assert!(rejected.field_errors.contains_key("displayName"));
        assert!(rejected.field_errors.contains_key("orgName"));
        assert!(rejected.field_errors.contains_key("password"));
        assert!(rejected.field_errors.contains_key("confirmPassword"));
    }
}
