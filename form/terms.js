// The affordability form: lines, statements and terms. One copy, used by the page the client sees
// (form/index.html) and by the server that writes the signed PDF. Same wording as the form on
// ecoloan.co.za (version 2026-12-31.2). Change both together and raise VERSION.
export const VERSION = '2026-12-31.2';
export const INCOME = [['gross', 'Gross pay'], ['net', 'Take-home pay'], ['other', 'Other income']];
export const EXPENSES = [['bond', 'Bond'], ['rent', 'Rent'], ['car', 'Car repayments'], ['water', 'Water and lights'], ['food', 'Groceries'], ['transport', 'Transport'], ['school', 'School payments'], ['family', 'Dependants'], ['insurance', 'Insurance'], ['clothing', 'Clothing accounts'], ['loans', 'Other loans'], ['cards', 'Credit cards'], ['rest', 'Anything else']];
export const BANKS = ['Capitec', 'FNB', 'Absa', 'Standard Bank', 'Nedbank', 'TymeBank', 'African Bank', 'Discovery Bank', 'Investec', 'Other'];
export const DECLARATIONS = [
  [
    "true",
    "Everything in this form is true and complete, and it lists all my income, debts and monthly expenses."
  ],
  [
    "credit",
    "I give Ecoloans permission to do a credit check on me and to verify my income and employment."
  ],
  [
    "popia",
    "Ecoloans may process and store my personal information to assess this application, as set out in the privacy notice."
  ],
  [
    "terms",
    "I have read and agree to the Terms and conditions of this form."
  ],
  [
    "esign",
    "I agree. By ticking this box and typing my name, I am signing this form electronically. I want this to count as my signature, the same as signing by hand."
  ]
];
export const TERMS = [
  [
    "About this form",
    "This form is part of your loan application to Ecoloans (Pty) Ltd, company registration 2023/848161/07, a registered credit provider, NCRCP18811 (“Ecoloans”, “we”, “us”). It helps us assess whether you can afford the loan. It is not a quotation, a loan offer or a loan agreement, and completing it does not mean the loan is approved."
  ],
  [
    "Your duty to tell the truth",
    "Section 81(1) of the National Credit Act 34 of 2005 says you must answer our questions fully and truthfully. Regulation 23A says you must tell us about all your debts and give us genuine documents. If you do not, we may decline your application, and under section 81(4) you may lose the right to claim that the loan was reckless credit."
  ],
  [
    "How we assess affordability",
    "We compare this form with your payslips, bank statements and credit bureau records. By law we must also use the minimum living expense amounts in Regulation 23A, so we may work with a higher expense figure than the one you gave. If your expenses are below those amounts, we may ask you to explain them in writing."
  ],
  [
    "Credit check and verification",
    "You allow us to get credit information about you from registered credit bureaus, and to confirm the details in this form with your employer and your bank, for this application only. The credit check may show on the credit record."
  ],
  [
    "Your personal information",
    "We process your personal information under the Protection of Personal Information Act 4 of 2013 to check your identity, assess this application, manage any loan and meet our legal duties. We share it only as our privacy notice explains. If the application does not become a loan, we keep it for 3 years. If it does, we keep it for 5 years after the loan ends."
  ],
  [
    "Your privacy rights",
    "You may ask what we hold about you, ask us to correct or delete it, object to how we use it, or withdraw your consent. If you withdraw consent before we decide, we may not be able to continue with the application. You may complain to the Information Regulator at inforegulator.org.za."
  ],
  [
    "If something changes",
    "Tell us before you sign a loan agreement if your income, debts or expenses change."
  ],
  [
    "Signing electronically",
    "Typing your name and ticking “I agree” is your electronic signature under section 13 of the Electronic Communications and Transactions Act 25 of 2002. We record the date and time of each tick and a check code, so that changes to this record can be detected."
  ],
  [
    "Your other rights",
    "You may ask for a copy of this form at any time, free of charge. If we decline your application, you may ask us for the reasons in writing. Nothing in this form takes away a right that the law gives you."
  ],
  [
    "Questions and complaints",
    "Contact us first: WhatsApp 079 101 0243, info@ecoloan.co.za, or 4533 Ext 7 East, Jouberton, Klerksdorp, 2574. If we cannot resolve it, you may contact the National Credit Regulator at www.ncr.org.za or 0860 627 627."
  ]
];
// What a client ticks to sign a loan contract from a link. Used by the page and the signing server.
export const SIGN_LINES = [
  ['read', 'I have read this contract, and I understand what the loan costs and when I must pay it back.'],
  ['debit', 'Ecoloans may collect the total on the date in this contract by DebiCheck, once I approve it with my bank.'],
  ['sign', 'I agree. By ticking this box and typing my name, I am signing this contract electronically. I want this to count as my signature, the same as signing by hand.']
];
export const LOGO = 'M2 280L0 278L0 264C0 255 0 249 1 249C1 248 2 246 3 244C4 238 9 232 15 228C18 227 23 223 26 221C33 216 38 210 40 203C40 200 40 175 41 120C41 59 41 41 41 40C43 39 79 39 80 40C82 42 81 175 79 180C76 189 73 192 55 203C50 207 47 211 44 216L42 221L41 250C41 270 41 279 40 280C39 283 5 283 2 280ZM82 280C80 277 80 196 83 191C86 183 89 181 100 173C112 165 115 162 118 155L120 151L120 96C120 31 117 39 141 39C164 39 161 33 161 82C160 134 160 136 144 146C142 147 139 149 137 150C130 154 125 161 122 167C121 171 121 176 121 224C122 269 121 277 120 279L119 282L101 282C84 282 83 282 82 280ZM162 280C160 277 160 165 161 148C162 134 165 131 181 120C200 107 200 106 200 69C200 35 198 39 220 39C243 39 241 37 241 58L240 74L238 79C235 85 224 96 220 96C217 96 206 107 203 112L201 117L201 198C201 295 204 282 181 282L163 282L162 280ZM231 278C231 277 231 277 231 276C231 275 230 275 229 274C227 274 226 269 228 268C229 266 231 268 231 271C231 273 231 274 233 274C234 275 236 273 236 271C236 268 239 266 240 268C243 271 234 281 231 278ZM807 259C781 256 764 242 758 216L756 208L755 106C755 51 755 4 756 2L756 0L780 0L803 0L803 97C803 211 803 207 812 215C817 221 836 224 843 220C846 218 846 220 847 237C848 256 848 255 841 257C832 259 821 260 807 259ZM913 258C887 255 862 240 850 219C849 217 847 214 847 214C838 198 833 162 838 143C839 139 840 136 840 135C840 134 841 133 842 131C842 129 843 127 843 127C843 126 845 122 847 118C847 117 848 116 849 115C871 73 948 58 986 89C987 90 989 91 990 92C1037 128 1033 214 983 246C977 250 965 255 962 255C962 255 960 256 958 256C950 259 928 260 913 258ZM1082 258C1058 255 1040 241 1030 219C1026 210 1028 186 1034 178C1034 177 1035 176 1035 176C1035 175 1045 166 1047 164C1052 161 1063 156 1065 156C1065 156 1067 155 1069 155C1071 154 1076 153 1079 153C1083 152 1088 151 1090 151C1097 150 1120 149 1135 149C1153 148 1152 149 1150 133C1146 111 1117 102 1082 113C1073 116 1069 117 1063 120C1059 122 1056 123 1056 123C1056 123 1055 124 1054 124C1051 127 1048 127 1047 123C1046 122 1046 120 1045 119C1044 118 1044 117 1044 116C1044 116 1043 114 1042 112C1042 111 1041 109 1041 109C1041 108 1040 106 1040 105C1036 97 1036 96 1036 95C1037 94 1047 88 1053 85C1056 84 1076 78 1077 78C1078 78 1081 77 1084 77C1143 63 1187 84 1195 129C1197 141 1197 254 1195 255C1194 256 1156 256 1155 255C1155 254 1154 250 1154 240C1154 224 1154 224 1149 232C1136 253 1112 263 1082 258ZM1461 258C1437 256 1402 244 1402 238C1402 238 1405 230 1406 229C1407 228 1407 226 1407 226C1407 225 1408 224 1408 223C1409 222 1410 219 1410 218C1414 208 1415 207 1418 208C1447 227 1499 231 1513 216C1524 204 1514 189 1494 186C1491 186 1484 185 1466 182C1461 181 1456 180 1455 180C1413 180 1391 126 1421 95C1432 83 1448 76 1470 74C1489 72 1516 74 1529 80C1530 80 1532 81 1533 81C1534 81 1547 87 1550 90C1555 93 1555 94 1553 98C1552 101 1550 106 1546 114C1542 125 1542 125 1537 122C1505 100 1449 104 1449 128C1449 141 1457 145 1488 150C1492 150 1496 151 1497 151C1499 152 1501 152 1504 153C1532 156 1554 170 1557 188C1558 189 1558 191 1559 191C1560 193 1561 212 1559 214C1558 214 1558 216 1557 217C1557 220 1554 226 1552 231C1549 235 1540 244 1535 246C1526 251 1524 252 1521 253C1505 259 1484 261 1461 258ZM302 255C292 254 282 248 274 240C253 219 251 184 269 145C280 119 301 93 320 80C336 70 343 66 359 62C396 52 431 76 418 103C414 111 413 113 410 118C400 134 378 149 354 157C338 162 327 164 302 166C295 167 295 167 294 174C285 233 337 255 387 213C394 207 394 207 397 209C399 212 399 213 392 219C369 239 354 248 330 254C325 255 308 256 302 255ZM461 255C397 243 406 134 477 83C478 82 480 81 481 80C526 45 587 59 574 102C566 127 535 126 540 101C540 99 542 96 547 91C558 79 556 71 541 68C518 64 495 82 473 119C472 121 468 129 467 133C466 135 465 137 464 139C459 149 454 169 453 180C447 242 500 259 544 210C551 203 550 203 554 206L556 208L554 211C523 245 490 261 461 255ZM613 255C598 253 584 242 574 225C565 209 564 180 572 159C576 147 579 141 584 130C628 51 721 35 742 104C745 112 745 140 743 144C743 144 742 147 742 150C741 155 739 161 736 168C734 175 732 180 731 181C730 181 729 183 728 185C709 227 652 261 613 255ZM1218 255C1218 254 1218 78 1218 77C1219 76 1261 76 1262 77C1263 78 1263 82 1263 92C1263 107 1263 107 1267 102C1289 67 1351 63 1376 93C1382 102 1385 108 1388 122C1391 132 1392 253 1390 255C1389 256 1346 256 1344 255C1343 255 1343 242 1343 198C1343 148 1343 141 1342 136C1333 97 1276 104 1266 146C1266 147 1266 171 1266 200C1266 233 1266 254 1265 254C1264 256 1219 257 1218 255ZM642 244C655 240 672 226 678 212C679 212 680 210 681 208C686 200 694 181 697 172C698 169 700 164 700 162C717 118 714 81 694 71C674 63 651 74 634 102C632 105 630 108 629 109C628 112 618 132 618 133C618 133 618 135 617 135C616 136 616 138 615 139C615 140 614 142 614 144C590 210 602 254 642 244ZM1116 225C1136 222 1148 206 1151 182C1152 168 1084 177 1077 191C1066 211 1088 230 1116 225ZM944 220C983 207 987 132 950 115C945 112 943 112 937 111C921 109 911 112 900 121C895 125 888 135 888 138C888 139 887 141 887 142C885 146 883 163 884 175C887 202 899 217 922 222C926 222 939 221 944 220ZM308 157C327 154 343 150 351 145C385 124 401 86 383 72C378 68 366 67 359 71C357 71 355 72 355 72C350 72 329 92 320 106C318 110 310 124 310 124C310 124 309 127 308 129C304 137 303 139 303 140C303 140 302 142 302 144C298 154 297 158 299 158C299 158 303 158 308 157Z';
