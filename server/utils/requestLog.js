const fs = require("fs");

function appendRequestToTestFile(testFilePath, html, sizeKb) {
    const timestamp = new Date().toISOString();
    const entry = [
        `${"-".repeat(60)}`,
        `Timestamp : ${timestamp}`,
        `Size      : ${sizeKb} KB`,
        `Chars     : ${html.length}`,
        `HTML      :`,
        html,
        "",
    ].join("\n");

    fs.writeFile(testFilePath, entry, "utf8", (err) => {
        if (err) console.error("[Auto-Fill] Failed to write test.txt:", err.message);
        else console.log("[Auto-Fill] Data written to test.txt (previous content cleared)");
    });
}

module.exports = {
    appendRequestToTestFile,
};
