function getGradeKey(item) {
    return [
        item.Year || "",
        item.Term || "",
        item.Code || "",
        item.Descriptive || item.Subject || ""
    ].join("|");
}

function calcGWA(grades, gradeOverrides = new Map()) {
    const rows = Array.isArray(grades) ? grades : (grades && grades.data) || [];
    let totalUnits = 0;
    let totalWeightedGrades = 0;

    rows.forEach((item, index) => {
        const override = gradeOverrides.get(getGradeKey(item));
        const grade = parseFloat(override ?? item.Grade);
        const units = parseFloat(item.Units);
        if (!isNaN(grade) && !isNaN(units)) {
            totalUnits += units;
            totalWeightedGrades += grade * units;
        }
    });

    if (totalUnits === 0) return "N/A";
    return (totalWeightedGrades / totalUnits).toFixed(4);
}

function getYearLabel(item) {
    const yearFields = [
        "Year", "year", "AcademicYear", "academicYear",
        "SchoolYear", "schoolYear", "YearLevel", "yearLevel"
    ];
    let fallbackLabel = "";

    for (const field of yearFields) {
        if (item && item[field] !== undefined && String(item[field]).trim()) {
            const rawLabel = String(item[field]).trim();
            const academicYear = rawLabel.match(/\b(20\d{2})\s*[-–]\s*(20\d{2})\b/);
            if (academicYear) return `${academicYear[1]}-${academicYear[2]}`;
            if (!fallbackLabel) fallbackLabel = rawLabel;
        }
    }

    return fallbackLabel || "All Grades";
}

function groupGradesByYear(grades) {
    const groups = new Map();

    grades.forEach(item => {
        const year = getYearLabel(item);
        if (!groups.has(year)) groups.set(year, []);
        groups.get(year).push(item);
    });

    return groups;
}

function appendGradeRows(tbody, grades, { editable = false, gradeOverrides = new Map(), onGradeInput } = {}) {
    tbody.textContent = "";

    grades.forEach((item, index) => {
        const row = document.createElement("tr");
        const subjectCell = document.createElement("td");
        subjectCell.textContent = item.Descriptive || item.Subject || "—";
        row.appendChild(subjectCell);

        const unitsCell = document.createElement("td");
        unitsCell.textContent = item.Units || "—";
        row.appendChild(unitsCell);

        const gradeCell = document.createElement("td");
        const gradeKey = getGradeKey(item);
        const hasGrade = item.Grade !== undefined && item.Grade !== null &&
            String(item.Grade).trim() !== "" && !isNaN(parseFloat(item.Grade));

        if (editable && !hasGrade) {
            const input = document.createElement("input");
            input.className = "grade-input";
            input.type = "number";
            input.min = "0";
            input.max = "5";
            input.step = "0.01";
            input.placeholder = "Expected grade";
            input.setAttribute("aria-label", `Expected grade for ${item.Descriptive || item.Subject || "subject"}`);
            input.value = gradeOverrides.get(gradeKey) || "";
            input.addEventListener("input", () => onGradeInput(gradeKey, input.value));
            gradeCell.appendChild(input);
        } else {
            gradeCell.textContent = item.Grade || "—";
        }

        row.appendChild(gradeCell);
        tbody.appendChild(row);
    });
}

function showEmptyState(table, emptyState, shouldShow) {
    table.hidden = shouldShow;
    emptyState.hidden = !shouldShow;
}

document.addEventListener("DOMContentLoaded", () => {
    const mainView = document.getElementById("mainView");
    const cumulativeView = document.getElementById("cumulativeView");
    const cumulativeButton = document.getElementById("cumulativeButton");
    const backButton = document.getElementById("backButton");

    const gradeTable = document.getElementById("gradeTable");
    const gradeTbody = gradeTable.querySelector("tbody");
    const noDataMessage = document.getElementById("noDataMessage");
    const mainGwa = document.getElementById("mainGwa");

    const cumulativeTable = document.getElementById("cumulativeGradeTable");
    const cumulativeTbody = cumulativeTable.querySelector("tbody");
    const cumulativeNoDataMessage = document.getElementById("cumulativeNoDataMessage");
    const yearGwa = document.getElementById("yearGwa");
    const cumulativeGwa = document.getElementById("cumulativeGwa");
    const yearButtons = document.getElementById("yearButtons");

    let allGrades = [];
    let groups = new Map();
    let selectedYear = "";
    const gradeOverrides = new Map();

    function renderYearButtons() {
        yearButtons.textContent = "";

        groups.forEach((grades, year) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "year-button";
            button.setAttribute("role", "tab");
            button.setAttribute("aria-selected", String(year === selectedYear));
            button.textContent = year;
            button.addEventListener("click", () => {
                selectedYear = year;
                renderYearButtons();
                renderSelectedYear();
            });
            yearButtons.appendChild(button);
        });
    }

    function renderCumulativeView() {
        groups = groupGradesByYear(allGrades);
        selectedYear = groups.has(selectedYear) ? selectedYear : groups.keys().next().value || "";

        renderYearButtons();

        if (!allGrades.length) {
            showEmptyState(cumulativeTable, cumulativeNoDataMessage, true);
            yearGwa.textContent = "Year Cumulative GWA: N/A";
            cumulativeGwa.textContent = "Cumulative GWA: N/A";
            return;
        }

        showEmptyState(cumulativeTable, cumulativeNoDataMessage, false);
        renderSelectedYear();
    }

    function hasGradeOverrides() {
        return Array.from(gradeOverrides.values()).some(value => String(value).trim() !== "");
    }

    function renderPotentialGwa() {
        const selectedGrades = groups.get(selectedYear) || [];
        const label = hasGradeOverrides() ? "Potential " : "";
        yearGwa.textContent = `${label}Year Cumulative GWA: ${calcGWA(selectedGrades, gradeOverrides)}`;
        cumulativeGwa.textContent = `${label}Overall Cumulative GWA: ${calcGWA(allGrades, gradeOverrides)}`;
    }

    function renderSelectedYear() {
        const selectedGrades = groups.get(selectedYear) || [];
        appendGradeRows(cumulativeTbody, selectedGrades, {
            editable: true,
            gradeOverrides,
            onGradeInput: (gradeKey, value) => {
                if (value === "") gradeOverrides.delete(gradeKey);
                else gradeOverrides.set(gradeKey, value);
                renderPotentialGwa();
            }
        });
        renderPotentialGwa();
    }

    function showCumulativeView() {
        renderCumulativeView();
        mainView.hidden = true;
        cumulativeView.hidden = false;
        document.body.classList.add("showing-cumulative");
    }

    function showMainView() {
        cumulativeView.hidden = true;
        mainView.hidden = false;
        document.body.classList.remove("showing-cumulative");
    }

    cumulativeButton.addEventListener("click", showCumulativeView);
    backButton.addEventListener("click", showMainView);

    chrome.runtime.sendMessage({ action: "getGrades" }, response => {
        if (chrome.runtime.lastError) {
            console.error("Connection error:", chrome.runtime.lastError);
            return;
        }

        const currentGrades = response && Array.isArray(response.data) ? response.data : [];
        allGrades = response && Array.isArray(response.allData) ? response.allData : currentGrades;

        if (currentGrades.length) {
            gradeTable.hidden = false;
            noDataMessage.hidden = true;
            appendGradeRows(gradeTbody, currentGrades);
            mainGwa.textContent = `GWA: ${calcGWA(currentGrades)}`;
        } else {
            gradeTable.hidden = true;
            noDataMessage.hidden = false;
            mainGwa.textContent = "GWA: N/A";
        }

        if (!cumulativeView.hidden) renderCumulativeView();
    });
});
