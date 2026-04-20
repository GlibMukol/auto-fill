const fs = require("fs");
const path = require("path");

const RESUME_PATH = path.join(__dirname, "..", "resume.md");

function findDetailValue(markdown, label) {
    const pattern = new RegExp(`-\\s*\\*\\*${label}:\\*\\*\\s*(.+)$`, "im");
    const match = markdown.match(pattern);
    return match ? match[1].trim() : "";
}

function parseName(markdown) {
    const heading = markdown.match(/^#\s+(.+)$/m);
    const fullName = heading ? heading[1].trim() : "";
    const parts = fullName.split(/\s+/).filter(Boolean);

    return {
        fullName,
        firstName: parts[0] || "",
        lastName: parts.length > 1 ? parts[parts.length - 1] : "",
    };
}

function parseDateOfBirth(rawDob) {
    const value = String(rawDob || "").trim();
    const match = value.match(/^(\d{2})\.(\d{2})\.(\d{4})$/);
    if (!match) {
        return {
            raw: value,
            iso: "",
        };
    }

    const [, day, month, year] = match;
    return {
        raw: value,
        iso: `${year}-${month}-${day}`,
    };
}

function readResumeProfile() {
    const markdown = fs.readFileSync(RESUME_PATH, "utf8");

    const name = parseName(markdown);
    const location = findDetailValue(markdown, "Location");
    const phone = findDetailValue(markdown, "Phone");
    const email = findDetailValue(markdown, "Email");
    const dobRaw = findDetailValue(markdown, "Date of Birth");
    const dob = parseDateOfBirth(dobRaw);

    const locationParts = location
        .split(",")
        .map((part) => part.trim())
        .filter(Boolean);

    const city = locationParts[0] || "";
    const country = locationParts.length > 1 ? locationParts[locationParts.length - 1] : "";

    return {
        source: RESUME_PATH,
        fullName: name.fullName,
        firstName: name.firstName,
        lastName: name.lastName,
        email,
        phone,
        location,
        city,
        country,
        dateOfBirth: dob.raw,
        dateOfBirthIso: dob.iso,
        profileSummary:
            "Software Engineer with JavaScript/TypeScript, React, Node.js, and Express.js experience.",
    };
}

module.exports = {
    readResumeProfile,
};
