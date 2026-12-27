/**
 * Plain names for what was refused. Reviewers and the state's own categories abbreviate ("RTC/ Admit", "Hylan G F");
 * a patient searches for "residential treatment" or "knee injection".
 */

/** Different names for one treatment, written as they look after cleaning. Each points to the name that stays. */
const SAME: Record<string, readonly string[]> = {
  'residential center': [
    'residential',
    'residential center rtc',
    'psychiatric residential',
    'psychiatric residential center',
    'substance abuse residential center',
    'mental health residential',
    'mental health residential center',
  ],
  'residential eating disorder': ['eating disorder residential', 'eating disorder residential center'],
  'inpatient psychiatric hospitalization': [
    'acute inpatient psychiatric',
    'inpatient psychiatric',
    'inpatient mental health',
    'acute psychiatric inpatient',
    'acute inpatient psychiatric hospitalization',
  ],
  'partial hospitalization program': ['partial hospitalization'],
  'individual psychotherapy': ['psychotherapy'],
  'emergency room': ['emergency', 'emergency medical', 'emergency department', 'emergency room visit'],
  speech: ['speech language'],
  'speech occupational': ['occupational speech'],
  'breast tomosynthesis': ['digital breast tomosynthesis', '3d mammography', '3d digital breast tomosynthesis'],
  'positron emission tomography scan': [
    'pet',
    'pet scan',
    'pet ct',
    'pet ct scan',
    'positron emission tomography',
    'positron emission tomography computed tomography',
  ],
  'proton beam radiation': ['proton beam'],
  'hyaluronic acid': ['hyaluronate', 'hyaluronan', 'hylan g f', 'hylan g', 'viscosupplementation'],
  somatropin: ['growth hormone', 'human growth hormone'],
  'gastric bypass surgery': ['roux en y gastric bypass', 'gastric bypass'],
  'duodenal switch': ['gastric bypass duodenal switch'],
  chiropractic: ['chiropractic care'],
  linx: ['linx reflux management system', 'magnetic sphincter augmentation'],
  'continuous glucose monitor': ['continuous glucose monitoring system', 'continuous glucose monitoring'],
  'skilled nursing facility': ['skilled nursing facility care'],
  'radiofrequency ablation': ['radiofrequency neurolysis'],
  ketamine: ['ketamine infusion'],
};

const STAYS = new Map(Object.entries(SAME).flatMap(([name, others]) => others.map((other) => [other, name])));

/** Every other name, for matching free text. */
export const OTHER_NAMES: ReadonlyMap<string, string> = STAYS;

/** The name a treatment is counted under. */
export const sameTreatment = (name: string): string => STAYS.get(name) ?? name;

/** What people see, for the names cleaning leaves too bare or too long. The key is the topic's id. */
const SHOWN: Record<string, string> = {
  somatropin: 'Growth hormone (somatropin, Genotropin)',
  onabotulinumtoxina: 'Botox (onabotulinumtoxinA)',
  'residential-center': 'Residential mental health treatment',
  'residential-eating-disorder': 'Residential eating disorder treatment',
  'inpatient-psychiatric-hospitalization': 'Inpatient psychiatric care',
  'magnetic-resonance-imaging-lumbar-spine': 'MRI scan',
  speech: 'Speech therapy',
  physical: 'Physical therapy',
  occupational: 'Occupational therapy',
  'speech-occupational': 'Speech and occupational therapy',
  'physical-occupational': 'Physical and occupational therapy',
  'ledipasvir-sofosbuvir': 'Ledipasvir and sofosbuvir (Harvoni)',
  epclusa: 'Sofosbuvir (Sovaldi, Epclusa)',
  'glecaprevir-pibrentasvir': 'Glecaprevir and pibrentasvir (Mavyret)',
  'elbasvir-grazoprevir': 'Elbasvir and grazoprevir (Zepatier)',
  'ombitasvir-paritaprevir-ritonavir': 'Ombitasvir, paritaprevir and ritonavir (Viekira Pak)',
  'hyaluronic-acid': 'Hyaluronic acid knee injection (Orthovisc, Synvisc)',
  'breast-tomosynthesis': '3D mammogram (breast tomosynthesis)',
  'positron-emission-tomography-scan': 'PET scan',
  'acetaminophen-oxycodone': 'Hydrocodone or oxycodone with acetaminophen (Norco)',
  'oxycodone-acetaminophen': 'Oxycodone with acetaminophen (Percocet)',
  'proton-beam-radiation': 'Proton beam radiation',
  'gastric-bypass-surgery': 'Gastric bypass surgery (Roux-en-Y)',
  'laparoscopic-adjustable-gastric-banding': 'Adjustable gastric band (Lap-Band)',
  'laparoscopic-sleeve-gastrectomy': 'Sleeve gastrectomy',
  'skilled-nursing-facility': 'Skilled nursing facility stay',
  'skilled-nursing-visits': 'Skilled nursing visits at home',
  'emergency-room': 'Emergency room visit',
  'urgent-care': 'Urgent care visit',
  'radiofrequency-ablation': 'Radiofrequency ablation',
  'applied-behavioral-analysis': 'Applied behavior analysis (ABA)',
  'platelet-rich-plasma': 'Platelet-rich plasma injection (PRP)',
  'intensity-modulated-radiation': 'Intensity-modulated radiation (IMRT)',
  'stereotactic-body-radiation': 'Stereotactic body radiation (SBRT)',
  'intraoperative-radiation': 'Intraoperative radiation (IORT)',
  'advanced-lipoprotein-testing': 'Advanced lipoprotein testing',
  'repository-corticotropin': 'Corticotropin (Acthar)',
  immunoglobulin: 'Immunoglobulin infusion (IVIG)',
  'artificial-disc-replacement': 'Artificial disc replacement',
  'balloon-sinus-ostial-dilation': 'Balloon sinus dilation',
  'power-operated-vehicle': 'Mobility scooter (POV)',
  'hyperbaric-oxygen': 'Hyperbaric oxygen therapy',
  'epidural-steroid': 'Epidural steroid injection',
  'extracorporeal-shock-wave': 'Extracorporeal shock wave therapy',
  'wireless-endoscopy': 'Capsule endoscopy',
  linx: 'LINX reflux device',
  'genetic-testing': 'Genetic testing',
  'brca1-brca2-genetic-testing': 'BRCA genetic testing',
  'oncotype-dx-assay': 'Oncotype DX test',
  'decisiondx-melanoma': 'DecisionDx-Melanoma test',
  'afirma-gene-expression-classifier': 'Afirma thyroid gene test',
  'lumbar-spinal-fusion': 'Lumbar spinal fusion',
  'laser-hair-removal': 'Laser hair removal',
  'intradiscal-electrothermal': 'Intradiscal electrothermal therapy (IDET)',
  'percutaneous-tibial-nerve-stimulation': 'Tibial nerve stimulation (PTNS)',
  'enhanced-external-counterpulsation': 'External counterpulsation (EECP)',
  'coronary-ct-angiography': 'Coronary CT angiography',
  'magnetic-resonance-spectroscopy': 'Magnetic resonance spectroscopy',
  'inpatient-hospitalization': 'Hospital stay',
  'amphetamine-mixed-salts': 'Amphetamine salts (Adderall)',
  vision: 'Vision therapy',
  insulin: 'Insulin pump (Omnipod)',
  neurofeedback: 'Neurofeedback',
  'total-hip-arthroplasty': 'Hip replacement',
  'continuous-glucose-monitor': 'Continuous glucose monitor',
  'continuous-positive-airway-pressure-machine': 'CPAP machine',
  'continuous-passive-motion-machine': 'Continuous passive motion machine (CPM)',
  'transcranial-magnetic-stimulation': 'Transcranial magnetic stimulation (TMS)',
  'intensive-outpatient-program': 'Intensive outpatient program (IOP)',
  'partial-hospitalization-program': 'Partial hospitalization program (PHP)',
  'monitored-anesthesia-care': 'Monitored anesthesia care (MAC)',
  'high-intensity-focused-ultrasound': 'High-intensity focused ultrasound (HIFU)',
  'transoral-incisionless-fundoplication': 'Transoral incisionless fundoplication (TIF)',
  'vagus-nerve-stimulation': 'Vagus nerve stimulation (VNS)',
};

const capital = (value: string): string => value.charAt(0).toUpperCase() + value.slice(1);

/** "Evolocumab (Repatha)", with the brand in brackets when reviewers often used it. */
export function shownName(id: string, first: string, second?: string): string {
  return SHOWN[id] ?? (second ? `${capital(first)} (${second.split(' ').map(capital).join(' ')})` : capital(first));
}

/** The state's categories, in words a patient would use. */
const CATEGORY: Record<string, string> = {
  Pharmacy: 'Medicine',
  'Diag Imag & Screen': 'Imaging and tests',
  'Mental Health': 'Mental health',
  DME: 'Medical equipment',
  'Durable Med Equip': 'Medical equipment',
  'Pain Management': 'Pain treatment',
  'Cancer Care': 'Cancer care',
  'Rehab/ Svc - Outpt': 'Outpatient rehabilitation',
  'Orthopedic Proc': 'Bone and joint surgery',
  'Gen Surg Proc': 'General surgery',
  'Reconstr/Plast Proc': 'Reconstructive surgery',
  'Elect/Therm/Radfreq': 'Electrical and heat treatment',
  'Autism Related Tx': 'Autism treatment',
  'Diag/ MD Eval': 'Seeing a doctor',
  'Emergency/Urg Care': 'Emergency care',
  'Rehab/Svcs SNF Inpt': 'Skilled nursing facility',
  'Cardio-Vasc Proc': 'Heart and vessel treatment',
  'Special Proc': 'Special procedure',
  'Ear-Nose-Thro Proc': 'Ear, nose and throat surgery',
  'Alternative Tx': 'Alternative treatment',
  'Acute Med Svc Inpt': 'Hospital stay',
  'Ob-Gyn Proc': 'Gynecology',
  'Chiropractic Care': 'Chiropractic care',
  'Neurosurgery Proc': 'Neurosurgery',
  'Dent/Orthodont Proc': 'Dental treatment',
  'Home Health Care': 'Care at home',
  'Vision Services': 'Vision care',
  'Vision Services/Ophthalmology': 'Vision care',
  'Urology Proc': 'Urology',
  'Ophthalmology Proc': 'Eye surgery',
  'Prev Health Screen': 'Preventive care',
};

const WORD: [RegExp, string][] = [
  [/\bRTC\b/g, 'residential treatment'],
  [/\bSCP Consult Refer\b/g, 'referral to a specialist'],
  [/\bOngoing OON Tx\b/g, 'ongoing care outside the network'],
  [/\bReq 2nd Opin\/OON\b/g, 'second opinion outside the network'],
  [/\bOON\b/g, 'outside the network'],
  [/\bIn-Net\b/g, 'in the network'],
  [/\bPCP\b/g, 'primary care'],
  [/\bAcad Ctr\b/g, 'academic center'],
  [/\b(MSK|CNS|ENT|ICU|CT|MRI|PET|TMS|IVIG|CPM|EKG|TENS|TMJ|GI|GERD|FDA|SPECT|ACL)\b/g, '$1'],
  [/\bAppld Behav Analysis\b/g, 'applied behavior analysis'],
  [/\bETOH\b/g, 'alcohol'],
  [/\bViscosupp\b/g, 'knee'],
  [/\bIndivid\b/g, 'individual'],
  [/\bCounsel\b/g, 'counseling'],
  [/\bIntensive Outpt Prog\b/g, 'intensive outpatient program'],
  [/\bOutpt\b/g, 'outpatient'],
  [/\b(Inpt|Inpat)\b/g, 'inpatient'],
  [/\b(Dischg|Dishcharge)\b/g, 'discharge'],
  [/\bRx\b|\bRX\b/g, 'medicine'],
  [/\bTx\b|\bTmt\b/g, 'treatment'],
  [/\bProg\b/g, 'program'],
  [/\bProc\b/g, 'procedure'],
  [/\bThr?py\b|\bThera\b/g, 'therapy'],
  [/\bRepl\b/g, 'replacement'],
  [/\bCont Glucose\b/g, 'continuous glucose'],
  [/\bC-Pap\b/g, 'CPAP'],
  [/\bMgmt\b/g, 'management'],
  [/\bRadiofreq Ablat\b/g, 'radiofrequency ablation'],
  [/\bBariatric Duod Swtch\b/g, 'duodenal switch'],
  [/\bSkill Nsg Vsts\b/g, 'skilled nursing visits'],
  [/\bExtracorp\b/g, 'extracorporeal'],
  [/\bHyperbaric O2 Chamb\b/g, 'hyperbaric oxygen'],
  [/\bFormulary v Non Form\b/g, 'not on the plan’s list'],
];

/** "Mental Health / RTC/ Admit" becomes "Mental health: residential treatment, admission". */
export function shownGroup(group: string): string {
  const [category, ...rest] = group.split(' / ');
  const head = CATEGORY[category] ?? category;
  let tail = rest.join(', ').trim();
  if (tail === '' || tail === 'Other' || tail === category) return `${head}, other`;
  for (const [from, to] of WORD) tail = tail.replace(from, to);
  tail = tail.replace(/\/\s*Admit\b/g, ', admission').replace(/\/\s*/g, ', ');
  const words = tail
    .split(' ')
    .map((word) => (/^[A-Z][a-z]/.test(word) ? word.toLowerCase() : word))
    .join(' ');
  return `${head}: ${words}`;
}
