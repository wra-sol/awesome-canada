export function resolveDefaultSortOrderForColumn(columnKey, defaultSortOrder = "desc", getDefaultSortOrderForColumn) {
    return getDefaultSortOrderForColumn?.(columnKey) ?? defaultSortOrder;
}
export function applySortOrder(compareResult, sortOrder) {
    return sortOrder === "asc" ? compareResult : -compareResult;
}
export function getNextSingleSortState({ columnKey, currentSortBy, currentSortOrder, defaultSortOrder = "desc", getDefaultSortOrderForColumn, }) {
    if (currentSortBy === columnKey) {
        return {
            sortBy: columnKey,
            sortOrder: currentSortOrder === "asc" ? "desc" : "asc",
        };
    }
    return {
        sortBy: columnKey,
        sortOrder: resolveDefaultSortOrderForColumn(columnKey, defaultSortOrder, getDefaultSortOrderForColumn),
    };
}
export function getNextSortRules({ columnKey, currentRules, append = false, defaultSortOrder = "desc", getDefaultSortOrderForColumn, }) {
    const existingRuleIndex = currentRules.findIndex((rule) => rule.column === columnKey);
    if (!append) {
        const existingPrimaryRule = existingRuleIndex === 0 ? currentRules[0] : null;
        if (existingPrimaryRule) {
            return [
                {
                    ...existingPrimaryRule,
                    order: existingPrimaryRule.order === "asc" ? "desc" : "asc",
                },
            ];
        }
        return [
            {
                column: columnKey,
                order: resolveDefaultSortOrderForColumn(columnKey, defaultSortOrder, getDefaultSortOrderForColumn),
            },
        ];
    }
    if (existingRuleIndex >= 0) {
        const existingRule = currentRules[existingRuleIndex];
        return currentRules.map((rule, index) => index === existingRuleIndex
            ? {
                ...existingRule,
                order: existingRule.order === "asc" ? "desc" : "asc",
            }
            : rule);
    }
    return [
        ...currentRules,
        {
            column: columnKey,
            order: resolveDefaultSortOrderForColumn(columnKey, defaultSortOrder, getDefaultSortOrderForColumn),
        },
    ];
}
export function compareNullableValues(left, right, compareValues, sortOrder) {
    if (left == null && right == null)
        return 0;
    if (left == null)
        return 1;
    if (right == null)
        return -1;
    return applySortOrder(compareValues(left, right), sortOrder);
}
export function createNullableComparator(compareValues, sortOrder) {
    return (left, right) => compareNullableValues(left, right, compareValues, sortOrder);
}
export function getAriaSortValue(activeSortBy, activeSortOrder, columnKey) {
    if (activeSortBy !== columnKey)
        return "none";
    return activeSortOrder === "asc" ? "ascending" : "descending";
}
