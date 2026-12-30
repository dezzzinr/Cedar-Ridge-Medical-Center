'use strict';

/**
 * Patient stories. Written as anonymised, representative testimonials for a
 * demo site — swap in real consented patient quotes (and photos) before launch.
 */
const STORIES = [
  {
    id: 'maria-g',
    name: 'Maria G.',
    initials: 'MG',
    age: 41,
    city: 'Round Rock',
    dept: 'paeds',
    year: 2026,
    photo: '/images/story1.jpg',
    headline: 'Seen before I finished the form',
    quote:
      'I came in at 2am with my son\u2019s fever and expected to wait half the night. A nurse took his vitals while I was still filling in the form at reception, and we were in a bay within ten minutes. The pediatric team called us twice the following week to check on him.',
    treatment: 'Pediatric emergency care'
  },
  {
    id: 'david-o',
    name: 'David O.',
    initials: 'DO',
    age: 35,
    city: 'Pflugerville',
    dept: 'surgery',
    year: 2025,
    photo: '/images/story2.jpg',
    headline: 'He drew the operation on paper',
    quote:
      'The surgeon drew my procedure on a sheet of paper and explained the cost line by line before I agreed to anything. No one has ever done that for me in a hospital. That honesty is why my whole family now comes here.',
    treatment: 'Hernia repair'
  },
  {
    id: 'jasmine-t',
    name: 'Jasmine T.',
    initials: 'JT',
    age: 28,
    city: 'Georgetown',
    dept: 'cardio',
    year: 2026,
    photo: '/images/story4.jpg',
    headline: 'Booked online, out in 45 minutes',
    quote:
      'Booking online saved me a whole morning. I picked Dr. Reyes, arrived at 9:05 and was walking out with my prescription by 9:50. The front desk had already confirmed everything by text the night before.',
    treatment: 'Cardiology consultation'
  },
  {
    id: 'harold-w',
    name: 'Harold W.',
    initials: 'HW',
    age: 72,
    city: 'Sun City',
    dept: 'internal',
    year: 2025,
    photo: '/images/story3.jpg',
    headline: 'They caught an irregular heartbeat',
    quote:
      'I came in for a routine physical and walked out with an ECG appointment the same afternoon. Dr. Brooks found an irregular rhythm I had no idea about, put me on a treatment plan, and my check-ups since have been calm and unhurried.',
    treatment: 'Internal medicine & cardiology'
  },
  {
    id: 'priya-r',
    name: 'Priya R.',
    initials: 'PR',
    age: 33,
    city: 'Cedar Park',
    dept: 'obgyn',
    year: 2026,
    photo: null,
    headline: 'Two babies, the same team',
    quote:
      'Both of my daughters were born here, and the second delivery was attended by the same midwife who looked after me the first time. She remembered my name and my first daughter\u2019s name. That continuity is worth more than anything.',
    treatment: 'Maternity & prenatal care'
  },
  {
    id: 'marcus-e',
    name: 'Marcus E.',
    initials: 'ME',
    age: 45,
    city: 'Hutto',
    dept: 'ortho',
    year: 2025,
    photo: null,
    headline: 'Back on the field in eleven weeks',
    quote:
      'A bad tackle tore my knee and I assumed my season was over. Surgery was straightforward, but the physical therapy plan is what got me running again. The therapists emailed me exercises between visits and never once made me feel behind.',
    treatment: 'Knee surgery & physical therapy'
  },
  {
    id: 'linda-p',
    name: 'Linda P.',
    initials: 'LP',
    age: 58,
    city: 'Austin',
    dept: 'internal',
    year: 2026,
    photo: null,
    headline: 'Never rushed, never talked down to',
    quote:
      'Nobody spoke over my head or rushed me out of the door. Dr. Kim sat with my husband and me for forty minutes and answered the same question three different ways until it made sense. When you are frightened, that patience is the medicine.',
    treatment: 'Hematology & oncology'
  },
  {
    id: 'elena-r',
    name: 'Elena R.',
    initials: 'ER',
    age: 38,
    city: 'Round Rock',
    dept: 'emergency',
    year: 2026,
    photo: null,
    headline: 'They explained everything to my son',
    quote:
      'After my son\u2019s accident the team treated him like a person, not a chart. The doctor knelt down and told him what the stitches would feel like before she started. He still talks about how brave he was that day.',
    treatment: 'Emergency care & stitches'
  },
  {
    id: 'grace-a',
    name: 'Grace A.',
    initials: 'GA',
    age: 66,
    city: 'Taylor',
    dept: 'diagnostics',
    year: 2025,
    photo: null,
    headline: 'Results the same afternoon',
    quote:
      'I had blood work and a scan in the morning and had both results on my phone before dinner. My daughter lives out of state and could see the numbers on her own copy. That kind of speed takes the worry out of waiting.',
    treatment: 'Laboratory & imaging'
  },
  {
    id: 'kevin-b',
    name: 'Kevin B.',
    initials: 'KB',
    age: 52,
    city: 'Leander',
    dept: 'cardio',
    year: 2024,
    photo: null,
    headline: 'Twelve minutes from my front door',
    quote:
      'I had my heart attack twelve minutes from the front door. The catheter lab was ready before the ambulance arrived and the cardiologist was already there. I keep a copy of the follow-up plan on my fridge — and tip my hat to those people every single day.',
    treatment: 'Emergency angioplasty'
  }
];

const featured = STORIES[0];
const pick = (n) => STORIES.slice(0, n);

module.exports = { STORIES, featured, pick, count: STORIES.length };
