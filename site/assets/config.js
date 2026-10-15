/* ============ EDIT THIS FILE ============ */
window.KA_CONFIG = {
  name: "The King's Academy",
  faculty: "Faculty of Social Sciences",

  /* Where the website's own payment tool lives. On Netlify this is "/api" (the functions that come
     with this project). When you open the pages straight from a file the site shows preview mode
     and simulates payments, whatever this says. */
  api: "/api",

  /* Leave this EMPTY. The WhatsApp class group link is kept in your backend (WHATSAPP_GROUP) and is
     sent to a student only after their payment is confirmed. A link here would be visible to everyone. */
  whatsappGroup: "",

  /* Bank transfer to your Kuda account. Students see these details, send the money, then enter the
     transaction ID from their receipt. The website's own payment tool checks it against the Kuda alert
     emails it reads. Fill in your real account number and name before going live. */
  bank: { name: "Kuda Bank", number: "2012671805", accountName: "NNADOZIE CHIBUZOR DAVID" },

  /* Seconds before a student is automatically sent to the WhatsApp group after paying. */
  redirectSeconds: 5,

  /* The ONE Google Form used for both the weekday and Sunday classes.
     It opens on the "payment received" screen, embedded in the page. */
  formUrl: "https://docs.google.com/forms/d/e/1FAIpQLScqrZQMjkFMNOfI0s2ZPFqB200N_aOYXten6-wCWosos-dMkw/viewform",

  /* Optional Jitsi Meet backup links, shown after payment. Use a room name nobody can guess,
     for example https://meet.jit.si/KingsAcademySunday-x7Q2mP9a */
  jitsi: { weekday: "", sunday: "" },

  /* Optional. Shown to students if something goes wrong. */
  contactEmail: "",

  weekday: { price: 16000, time: "7:30 PM to 9:30 PM" },

  sunday: {
    price: 1500,
    cap: 20,               /* maximum paid slots per Sunday */
    opensHour: 8,          /* booking opens at 8:00 AM on the Saturday before */
    holdMinutes: 10,       /* how long a slot is held while a student pays */
    time: "2:00 PM to 4:00 PM"
  },

  /* Summarized notes menu. One line per note. Leave url empty to show "Coming soon".
     Use a Google Drive or PDF link for url. */
  notes: [
    { course: "GST 107", title: "Summary notes", url: "" },
    { course: "GST 111", title: "Summary notes", url: "" },
    { course: "SOC 101", title: "Summary notes", url: "" },
    { course: "SOC 105", title: "Summary notes", url: "" },
    { course: "PSY 101", title: "Summary notes", url: "" },
    { course: "PSY 103", title: "Summary notes", url: "" },
    { course: "PSY 105", title: "Summary notes", url: "" },
    { course: "SSC 101", title: "Summary notes", url: "" },
    { course: "FIC 101", title: "Summary notes", url: "" }
  ],

  /* Only used in preview mode (api empty) */
  preview: { sundayTaken: 6 }
};
