/** The id of Overview's release calendar, which the band, the drawer and every next-release tag link to. */
export const CALENDAR_ID = "release-calendar";

/** The calendar's anchor opened at a day: "release-calendar-2027-01-13". */
export const calendarAnchor = (date) => (date ? `${CALENDAR_ID}-${date}` : CALENDAR_ID);

/** The day an anchor asks for, or null. */
export const anchorDay = (hash) => new RegExp(`^#?${CALENDAR_ID}-(\\d{4}-\\d{2}-\\d{2})$`).exec(hash ?? "")?.[1] ?? null;
