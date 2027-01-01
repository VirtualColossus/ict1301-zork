; ovl.asm - the overlays: kept on the drum, read into OVLA when wanted
; (see OVLOAD in zmach.asm). Their variables come and go with them.

; =====================================================================
; Overlay 1: divide, remainder, random, print_num
; =====================================================================
        SEGMENT OV1
        ORG  OVLA
ZDIV:   CALL SDIV
        LDB  DQ
        STB  RV
        J    STORERES
ZMOD:   CALL SDIV
        LDB  DR
        STB  RV
        J    STORERES

ZRANDOM: LDB OP1
        AND  K8000H         ; zero or negative: reseed
        JI   1, ZRNDPOS
ZRSEED: CLR  HT
        LDB  HT
        HSUB OP1
        AND  M4
        STB  RSEED
        HLD  RSEED
        JI   1, ZRS0
        CLR  RV
        J    STORERES
ZRS0:   LDB  KRSEED0
        STB  RSEED
        CLR  RV
        J    STORERES
ZRNDPOS: HLD OP1
        JI   1, ZRSEED
        LDB  RSEED          ; seed := 5 x seed + 3619 (hex), 16 bits
        HADD RSEED
        STB  HT
        HADD HT
        HADD RSEED
        HADD KRNDC
        AND  M4
        STB  RSEED
        STB  DX
        LDB  OP1
        STB  DY
        CALL UDIV
        LDB  DR
        HADD K1
        STB  RV
        J    STORERES

; SDIV - DQ, DR := signed OP1 div / mod OP2 (truncating)
SDIV:   ENTER LSD
        CLR  DNEGQ
        CLR  DNEGR
        LDB  OP1
        STB  DX
        AND  K8000H
        JI   1, SD1
        LDB  K10000H
        HSUB OP1
        STB  DX
        DLD  K1
        STB  DNEGQ
        STB  DNEGR
SD1:    LDB  OP2
        STB  DY
        AND  K8000H
        JI   1, SD2
        LDB  K10000H
        HSUB OP2
        STB  DY
        DLD  DNEGQ
        DSUB K1
        JI   1, SD1Z
        DLD  K1
        STB  DNEGQ
        J    SD2
SD1Z:   CLR  DNEGQ
SD2:    CALL UDIV
        DLD  DNEGQ
        JI   1, SD3
        LDB  K10000H
        HSUB DQ
        AND  M4
        STB  DQ
SD3:    DLD  DNEGR
        JI   1, SDRET
        LDB  K10000H
        HSUB DR
        AND  M4
        STB  DR
SDRET:  RET  LSD

; UDIV - DQ, DR := DX div / mod DY (unsigned, DY > 0), a hex digit at a time
UDIV:   ENTER LUD
        CLR  DQ
        DLD  K4
        STB  I
        LDB  DY
        SLB  3
        STB  DS             ; DY moved up 3 digits
UDLOOP: LDB  DQ
        SLB  1
        STB  DQ
UDSUB:  LDB  DX
        HSUB DS
        JI   3, UDNEXT
        STB  DX
        LDB  DQ
        HADD K1
        STB  DQ
        J    UDSUB
UDNEXT: LDB  DS
        SRB  1
        STB  DS
        DDEC I
        JI   1, UDRET
        J    UDLOOP
UDRET:  LDB  DX
        STB  DR
        RET  LUD

ZPNUM:  CALL PRNUM
        J    MAIN

PRNUM:  ENTER LPU
        LDB  OP1
        STB  NV
        AND  K8000H
        JI   1, PNPOS
        LDB  K2DH           ; '-'
        STB  PCH
        CALL PRCHAR
        LDB  K10000H
        HSUB OP1
        STB  NV
PNPOS:  CLR  PNSTART        ; 1 once a digit has been printed
        CLR  I
PNDIG:  MOD  I
        LDB  PTEN           ; 10000, 1000, 100, 10, 1 (hex)
        STB  PTV
        LDB  K30H
        STB  PCH
PNSUB:  LDB  NV
        HSUB PTV
        JI   3, PNOUT
        STB  NV
        LDB  PCH
        HADD K1
        STB  PCH
        J    PNSUB
PNOUT:  LDB  PCH            ; skip leading zeros, but not the last digit
        HSUB K30H
        JI   1, PNZERO
        J    PNPR
PNZERO: DLD  PNSTART
        JI   1, PNCHKL
        J    PNPR
PNCHKL: DLD  I
        DSUB K4
        JI   1, PNPR
        J    PNNEXT
PNPR:   DLD  K1
        STB  PNSTART
        CALL PRCHAR
PNNEXT: DINC I
        DLD  I
        DSUB K5
        JI   1, PNRET
        J    PNDIG
PNRET:  RET  LPU

DX:     WORD 000000000000
DY:     WORD 000000000000
DQ:     WORD 000000000000
DR:     WORD 000000000000
DS:     WORD 000000000000
DNEGQ:  DEC  0
DNEGR:  DEC  0
NV:     WORD 000000000000
PTV:    WORD 000000000000
PNSTART: DEC 0
LSD:    WORD 000000000000
LUD:    WORD 000000000000
LPU:    WORD 000000000000
K10000H: WORD 000000010000
KRNDC:  WORD 000000003619
KRSEED0: WORD 000000001234
PTEN:   WORD 000000002710   ; 10000, 1000, 100, 10, 1 (hex)
        WORD 0000000003E8
        WORD 000000000064
        WORD 00000000000A
        WORD 000000000001
        ENDSEG

; =====================================================================
; Overlay 2: insert_obj, remove_obj, get_next_prop, put_prop
; =====================================================================
        SEGMENT OV2
        ORG  OVLA
ZINSERT: LDB OP1            ; insert_obj O D
        STB  ON
        CALL OREMOVE
        LDB  OP2            ; child of D
        STB  ON
        CALL OBJADDR
        HADD K6
        STB  ZA
        CALL RDB
        LDB  ZV
        STB  HT2
        LDB  OP1            ; O.parent = D, O.sibling = old child of D
        STB  ON
        CALL OBJADDR
        HADD K4
        STB  ZA
        LDB  OP2
        STB  ZV
        CALL WRB
        LDB  ZA
        HADD K1
        STB  ZA
        LDB  HT2
        STB  ZV
        CALL WRB
        LDB  OP2            ; D.child = O
        STB  ON
        CALL OBJADDR
        HADD K6
        STB  ZA
        LDB  OP1
        STB  ZV
        CALL WRB
        J    MAIN

ZREMOVE: LDB OP1
        STB  ON
        CALL OREMOVE
        J    MAIN

OREMOVE: ENTER LOR
        LDB  ON
        STB  RON
        CALL OBJADDR
        HADD K4
        STB  ZA
        CALL RDB
        HLD  ZV
        JI   1, ORRET       ; no parent
        LDB  ZV
        STB  RPAR
        LDB  OA             ; its sibling
        HADD K5
        STB  ZA
        CALL RDB
        LDB  ZV
        STB  RSIB
        LDB  RPAR           ; first child of the parent?
        STB  ON
        CALL OBJADDR
        HADD K6
        STB  ZA
        CALL RDB
        LDB  ZV
        HSUB RON
        JI   1, ORFIRST
ORWALK: LDB  ZV             ; walk the siblings to the one before
        STB  ON
        CALL OBJADDR
        HADD K5
        STB  ZA
        CALL RDB
        LDB  ZV
        HSUB RON
        JI   1, ORLINK
        J    ORWALK
ORFIRST: ;ZA is the parent's child byte
ORLINK: LDB  RSIB
        STB  ZV
        CALL WRB
        LDB  RON            ; parent and sibling := 0
        STB  ON
        CALL OBJADDR
        HADD K4
        STB  ZA
        CLR  ZV
        CALL WRB
        LDB  ZA
        HADD K1
        STB  ZA
        CLR  ZV
        CALL WRB
ORRET:  LDB  RON
        STB  ON
        RET  LOR

ZGNPROP: HLD OP2            ; get_next_prop
        JI   1, ZGNFIRST
        CALL FINDPROP
        CALL PROPLEN        ; next size byte is at PA + PLEN
        LDB  PA
        HADD PLEN
        STB  ZA
        J    ZGNRD
ZGNFIRST: LDB OP1
        STB  ON
        CALL FIRSTPROP
ZGNRD:  CALL RDB
        LDB  ZV
        AND  K1FH
        STB  RV
        J    STORERES

ZPUTPROP: CALL FINDPROP
        CALL PROPLEN
        LDB  PA
        STB  ZA
        LDB  OP3
        STB  ZV
        DLD  PLEN
        DSUB K1
        JI   1, ZPPB
        CALL WRW
        J    MAIN
ZPPB:   CALL WRB
        J    MAIN

RON:    WORD 000000000000
RPAR:   WORD 000000000000
RSIB:   WORD 000000000000
LOR:    WORD 000000000000
        ENDSEG

; =====================================================================
; Overlay 3: read - a line from the Flexowriter keyboard, then words
; looked up in the dictionary
; =====================================================================
        SEGMENT OV3
        ORG  OVLA
ZSREAD: CALL FLUSHW
        LDB  OP1            ; text buffer: byte 0 is its size
        STB  ZA
        CALL RDB
        LDB  ZV
        HSUB K1
        STB  MAXC           ; room for this many characters
        CLR  NCH
SRKEY:  JI   68, SRGOT      ; wait for a key
        J    SRKEY
SRGOT:  CLR  KC             ; B := 0; type in puts the 1301 code in digits 1-2
        LDB  KC
        RAW  380056
        SRB  10
        STB  KC
        DSUB K9
        JI   1, SRENTER
        DLD  KC
        DSUB K7
        JI   1, SRCANCEL
        CALL KCONV          ; ZC := its ZSCII, 0 if not wanted
        HLD  ZC
        JI   1, SRKEY
        LDB  NCH
        HSUB MAXC
        JI   3, SRSTORE
        J    SRKEY          ; line full
SRSTORE: LDB OP1            ; into the text buffer, from byte 1
        HADD NCH
        HADD K1
        STB  ZA
        LDB  ZC
        STB  ZV
        CALL WRB
        LDB  NCH
        HADD K1
        STB  NCH
        CALL ECHO
        J    SRKEY
SRCANCEL: CLR NCH           ; CANCEL: start the line again
        CALL NEWLINE
        J    SRKEY
SRENTER: LDB OP1            ; ACCEPT: end the text with 0
        HADD NCH
        HADD K1
        STB  ZA
        CLR  ZV
        CALL WRB
        CALL NEWLINE
        CALL OVL4           ; the tokeniser replaces this overlay...
        J    ZTOKEN         ; ...and this jump is obeyed from the link
; KCONV - ZC := the ZSCII for 1301 code KC, or 0
KCONV:  ENTER LKC
        CLR  ZC
        LDB  KC
        AND  M1
        STB  KU             ; units digit
        LDB  KC
        SRB  1
        STB  KT             ; tens digit
        DLD  KT
        JI   1, KCZ0
        DSUB K1
        JI   1, KCZ1
        DSUB K1
        JI   1, KCZ2
        DSUB K1
        JI   1, KCZ3
        DSUB K1
        JI   1, KCZ4
        MOD  KU             ; 50-59: from the table
        LDB  SP5
        STB  ZC
        RET  LKC
KCZ0:    DLD  KU             ; 00 space, 02 tab (as a space)
        JI   1, KCSP
        DSUB K2
        JI   1, KCSP
        RET  LKC
KCSP:   LDB  K20H
        STB  ZC
        RET  LKC
KCZ1:    LDB  KU             ; 10-19: digits
        HADD K30H
        STB  ZC
        RET  LKC
KCZ2:    DLD  KU             ; 21-29: a-i (20 is the eleven key)
        JI   1, KCRET
        LDB  KU
        HADD K60H
        STB  ZC
        RET  LKC
KCZ3:    DLD  KU             ; 31-39: j-r (30 is the ten key)
        JI   1, KCRET
        LDB  KU
        HADD K69H
        STB  ZC
        RET  LKC
KCZ4:    DLD  KU             ; 40 *, 41 &, 42-49: s-z
        JI   1, KCSTAR
        DSUB K1
        JI   1, KCAMP
        LDB  KU
        HADD K71H
        STB  ZC
KCRET:  RET  LKC
KCSTAR: LDB  K2AH
        STB  ZC
        RET  LKC
KCAMP:  LDB  K26H
        STB  ZC
        RET  LKC

; ECHO - type ZC on the Flexowriter straight away (as the key is pressed)
ECHO:   ENTER LEC
        LDB  ZC
        STB  PCH
        CALL ZPTR
        DLD  TPTR
        STB  DWN
        CALL DRUMWORD
        LDB  DW
        STB  ECW
ECLOOP: LDB  ECW
        AND  M2
        STB  CODE
        HSUB KFF
        JI   1, ECRET
        CALL TYPEC
        LDB  ECW
        SRB  2
        STB  ECW
        J    ECLOOP
ECRET:  RET  LEC

; ---- overlay 3's data
MAXC:   WORD 000000000000
NCH:    WORD 000000000000
KC:     WORD 000000000000
ZC:     WORD 000000000000
KU:     WORD 000000000000
KT:     WORD 000000000000
ECW:    WORD 000000000000
LKC:    WORD 000000000000
LEC:    WORD 000000000000
K9:     DEC  9
K26H:   WORD 000000000026
K2AH:   WORD 00000000002A
K60H:   WORD 000000000060
K69H:   WORD 000000000069
K71H:   WORD 000000000071
SP5:    WORD 000000000000   ; 1301 codes 50-59: (50), $ % ) - ( / . @ ,
        WORD 000000000024
        WORD 000000000025
        WORD 000000000029
        WORD 00000000002D
        WORD 000000000028
        WORD 00000000002F
        WORD 00000000002E
        WORD 000000000040
        WORD 00000000002C
        ENDSEG

; =====================================================================
; Overlay 4: split the line into words and look them up
; =====================================================================
        SEGMENT OV4
        ORG  OVLA
ZTOKEN: LDB  OP2            ; parse buffer: byte 0 is its size in words
        STB  ZA
        CALL RDB
        LDB  ZV
        STB  MAXW
        CLR  NW
        LDB  OP2
        HADD K2
        STB  PE             ; where the next entry goes
        LDB  K1
        STB  P              ; position in the text buffer
TKLOOP: LDB  NW
        HSUB MAXW
        JI   1, TKDONE
        CALL GETC
        HLD  C
        JI   1, TKDONE      ; end of the text
        HSUB K20H
        JI   1, TKSKIP      ; space
        CALL ISSEP
        JI   1, TKWORD
        LDB  P              ; a separator is a word on its own
        STB  WST
        LDB  K1
        STB  WLN
        CLR  ZN
        LDB  C
        STB  ZCH
        CALL ADDCH
        LDB  P
        HADD K1
        STB  P
        CALL EMIT
        J    TKLOOP
TKSKIP: LDB  P
        HADD K1
        STB  P
        J    TKLOOP
TKWORD: LDB  P
        STB  WST
        CLR  WLN
        CLR  ZN
TKW2:   LDB  C
        STB  ZCH
        CALL ADDCH
        LDB  WLN
        HADD K1
        STB  WLN
        LDB  P
        HADD K1
        STB  P
        CALL GETC
        HLD  C
        JI   1, TKEND
        HSUB K20H
        JI   1, TKEND
        CALL ISSEP
        JI   1, TKW2
TKEND:  CALL EMIT
        J    TKLOOP
TKDONE: LDB  OP2            ; number of words
        HADD K1
        STB  ZA
        LDB  NW
        STB  ZV
        CALL WRB
        J    MAIN

; GETC - C := byte P of the text buffer
GETC:   ENTER LGC
        LDB  OP1
        HADD P
        STB  ZA
        CALL RDB
        LDB  ZV
        STB  C
        RET  LGC

; ISSEP - indicator 1 off if C is a dictionary separator, on if not
ISSEP:  ENTER LIS
        LDB  C
        HSUB KSEP1
        JI   1, ISYES
        LDB  C
        HSUB KSEP2
        JI   1, ISYES
        LDB  C
        HSUB KSEP3
        JI   1, ISYES
        DLD  K1             ; not a separator: B non-zero ... then
        DSUB K1             ; ... zero, so indicator 1 is on
        RET  LIS
ISYES:  DLD  K1             ; indicator 1 off
        RET  LIS

; ADDCH - add character ZCH's z-characters to the word
ADDCH:  ENTER LAD
        LDB  ZCH
        HSUB K61H
        JI   3, ADNL        ; below a
        LDB  ZCH
        HSUB K7BH
        JI   3, ADLET       ; a-z: one z-character, 6-31
        J    ADESC
ADLET:  LDB  ZCH
        HSUB K5BH
        STB  ZZ
        CALL PUTZ
        RET  LAD
ADNL:   LDB  ZCH
        HSUB K30H
        JI   3, ADPUN
        LDB  ZCH
        HSUB K3AH
        JI   3, ADDIG
        J    ADPUN
ADDIG:  LDB  ZCH            ; digits: shift to A2 (5), then 8-17
        HSUB K28H
        J    ADA2
ADPUN:  LDB  ZCH            ; punctuation in A2
        HSUB K2EH
        JI   1, ADDOT
        LDB  ZCH
        HSUB K2CH
        JI   1, ADCOM
        LDB  ZCH
        HSUB K2FH
        JI   1, ADSL
        LDB  ZCH
        HSUB K2DH
        JI   1, ADMIN
        LDB  ZCH
        HSUB K28H
        JI   1, ADLP
        LDB  ZCH
        HSUB K29H
        JI   1, ADRP
        J    ADESC
ADDOT:  LDB  K12H
        J    ADA2
ADCOM:  LDB  K13H
        J    ADA2
ADSL:   LDB  K1AH
        J    ADA2
ADMIN:  LDB  K1CH
        J    ADA2
ADLP:   LDB  K1EH
        J    ADA2
ADRP:   LDB  K1FH
ADA2:   STB  ZZ2
        LDB  K5
        STB  ZZ
        CALL PUTZ
        LDB  ZZ2
        STB  ZZ
        CALL PUTZ
        RET  LAD
ADESC:  LDB  K5             ; anything else: 5 6 then its ZSCII in two halves
        STB  ZZ
        CALL PUTZ
        LDB  K6
        STB  ZZ
        CALL PUTZ
        LDB  ZCH
        SRB  1
        STB  ZZ2
        MOD  ZZ2
        LDB  PLENT          ; (digit div 2) + 1
        HSUB K1
        STB  ZZ
        CALL PUTZ
        LDB  ZCH
        AND  K1FH
        STB  ZZ
        CALL PUTZ
        RET  LAD

; PUTZ - add z-character ZZ to the word, if it has fewer than six
PUTZ:   ENTER LPZ
        DLD  ZN
        DSUB K6
        JI   3, PZOK
        RET  LPZ
PZOK:   LDB  ZZ
        MOD  ZN
        STB  ZCS
        DINC ZN
        RET  LPZ

; EMIT - look the word up, and write its parse entry
EMIT:   ENTER LEM
EMPAD:  DLD  ZN             ; pad to six with 5s
        DSUB K6
        JI   1, EMENC
        LDB  K5
        STB  ZZ
        CALL PUTZ
        J    EMPAD
EMENC:  LDB  ZCS            ; first word: z0 x 1024 + z1 x 32 + z2
        STB  ZZ
        CALL Z1024
        STB  KEY
        LDB  ZCS+1
        STB  ZZ
        CALL Z32
        HADD KEY
        HADD ZCS+2
        SLB  4
        STB  KEY
        LDB  ZCS+3          ; second word, with the end bit
        STB  ZZ
        CALL Z1024
        HADD KEY
        HADD K8000H
        STB  KEY
        LDB  ZCS+4
        STB  ZZ
        CALL Z32
        HADD KEY
        HADD ZCS+5
        STB  KEY
        DLD  KDICT          ; search the dictionary
        STB  STBASE
        DLD  KNDICT
        STB  STN
        DLD  K4
        STB  SSH
        LDB  KEY
        STB  SKEY
        CALL SEARCH
        LDB  DW
        SRB  4
        HSUB KEY
        JI   1, EMFOUND
        CLR  DADR           ; not in the dictionary
        J    EMWR
EMFOUND: LDB DW
        AND  M4
        STB  DADR
EMWR:   LDB  PE             ; entry: address, length, position
        STB  ZA
        LDB  DADR
        STB  ZV
        CALL WRW
        LDB  PE
        HADD K2
        STB  ZA
        LDB  WLN
        STB  ZV
        CALL WRB
        LDB  PE
        HADD K3
        STB  ZA
        LDB  WST
        STB  ZV
        CALL WRB
        LDB  PE
        HADD K4
        STB  PE
        LDB  NW
        HADD K1
        STB  NW
        RET  LEM

; Z32, Z1024 - B := ZZ x 32 or x 1024
Z32:    ENTER LZ3
        LDB  ZZ
        HADD ZZ
        SLB  1
        RET  LZ3
Z1024:  ENTER LZ1
        LDB  ZZ
        HADD ZZ
        STB  ZZ2
        HADD ZZ2
        SLB  2
        RET  LZ1

; ---- overlay 4's data
MAXW:   WORD 000000000000
NW:     WORD 000000000000
PE:     WORD 000000000000
P:      WORD 000000000000
C:      WORD 000000000000
WST:    WORD 000000000000
WLN:    WORD 000000000000
ZCH:    WORD 000000000000
ZZ:     WORD 000000000000
ZZ2:    WORD 000000000000
ZN:     DEC  0
ZCS:    RES  6
KEY:    WORD 000000000000
DADR:   WORD 000000000000
LGC:    WORD 000000000000
LIS:    WORD 000000000000
LAD:    WORD 000000000000
LPZ:    WORD 000000000000
LEM:    WORD 000000000000
LZ3:    WORD 000000000000
LZ1:    WORD 000000000000
K12H:   WORD 000000000012
K13H:   WORD 000000000013
K1AH:   WORD 00000000001A
K1CH:   WORD 00000000001C
K1EH:   WORD 00000000001E
K28H:   WORD 000000000028
K29H:   WORD 000000000029
K2CH:   WORD 00000000002C
K2EH:   WORD 00000000002E
K2FH:   WORD 00000000002F
K3AH:   WORD 00000000003A
K5BH:   WORD 00000000005B
K61H:   WORD 000000000061
K7BH:   WORD 00000000007B
        ENDSEG

; =====================================================================
; Overlay 5: save, restore, restart
;
; A saved game goes on the magnetic tape on deck SVDECK (2), which needs a
; writing ring. SAVE rewinds it and writes 46 blocks: a header (ZORK and
; the release, the PC at the save instruction's branch, FPA, SPA, the
; random seed, then the Z-machine stack), then the 45 pages of dynamic
; memory, 52 words each. RESTORE rewinds and reads them back.
; The header is built in frame 2 and the pages pass through frame 0: the
; cache is emptied afterwards. Drum transfers wait until the tape has
; finished each block, as the manual requires.
; =====================================================================
        SEGMENT OV5
        ORG  OVLA
ZSAVE:  JI   82, SVRDY          ; the save deck ready...
        J    BRFALSE
SVRDY:  JI   79, SVRING         ; ...with a writing ring?
        J    BRFALSE
SVRING: CALL MEMFLUSH           ; the drum now holds the game
        CALL REWIND
        LDB  KMAGIC             ; header
        STB  HBUF
        LDB  PCZ
        STB  HBUF+1
        LDB  FPA
        STB  HBUF+2
        LDB  SPA
        STB  HBUF+3
        LDB  RSEED
        STB  HBUF+4
        DLD  KZSTK              ; then the stack
        STB  SV1
        DLD  KHB5
        STB  SVK
SVSTK:  DLD  SV1
        DSUB SPA
        JI   1, SVHEND
        MOD  SV1
        LDB  0
        MOD  SVK
        STB  0
        DINC SV1
        DINC SVK
        J    SVSTK
SVHEND: CALL ALLF               ; end of block marker
        MOD  SVK
        STB  0
        DBL  390012, HBUF       ; write the header block
        CALL TWAITW
        CLR  SVP                ; each page of dynamic memory
SVPAGE: CALL PDEC7
        LDB  KRDA               ; drum -> frame 0
        STB  SVSL
        LDB  SVD
        OR   SVSL
        J    SVSL
SVPGOT: CALL ALLF
        STB  FRAMES+52
        DBL  390012, FRAMES     ; write it as a block
        CALL TWAITW
        DINC SVP
        DLD  SVP
        DSUB KNDYN
        JI   1, SVDONE
        J    SVPAGE
SVDONE: CALL CACHEOFF
        J    BRTRUE
SVSL:   WORD 000000000000
        J    SVPGOT

ZRESTORE: JI 82, RSRDY          ; the save deck ready?
        J    BRFALSE
RSRDY:  CALL REWIND
        DBL  390022, HBUF       ; the header block
        CALL TWAITR
        LDB  HBUF
        HSUB KMAGIC
        JI   1, RSOK
        J    BRFALSE            ; not a Zork save tape
RSOK:   CALL MEMFLUSH           ; (nothing of the old game is kept, but the
        CLR  SVP                ;  cache must not write over what is read)
RSPAGE: DBL  390022, FRAMES     ; each page: tape -> frame 0 -> drum
        CALL TWAITR
        CALL PDEC7
        LDB  KWRA
        STB  RSSL
        LDB  SVD
        OR   RSSL
        J    RSSL
RSPGOT: DINC SVP
        DLD  SVP
        DSUB KNDYN
        JI   1, RSSTK
        J    RSPAGE
RSSTK:  DLD  KHB5               ; the stack
        STB  SVK
        DLD  KZSTK
        STB  SV1
RSSTL:  DLD  SV1
        DSUB HBUF+3
        JI   1, RSREG
        MOD  SVK
        LDB  0
        MOD  SV1
        STB  0
        DINC SV1
        DINC SVK
        J    RSSTL
RSREG:  LDB  HBUF+1
        STB  PCZ
        LDB  HBUF+2
        STB  FPA
        LDB  HBUF+3
        STB  SPA
        LDB  HBUF+4
        STB  RSEED
        CALL CACHEOFF
        J    BRTRUE             ; carry on as the save did
RSSL:   WORD 000000000000
        J    RSPGOT

ZRESTART: CALL RESETMEM
        DLD  KZSTK
        STB  FPA
        DADD K1
        STB  SPA
        LDB  KINITPC
        STB  PCZ
        CLR  PCC
        CLR  PCVAL
        J    MAIN

; RESETMEM - dynamic memory back to the game as loaded, from the installation
; tape on deck 1 (the drums have no room for a copy): rewind it, pass over
; the loader block, then read the first KNRB drum blocks into TBUF, each led
; by the 80 order that writes it to the drum, and obey that order, as the
; loader does. The blocks pass through the page frames: empty the cache after.
TBUF    EQU  1600               ; where the tape's 80 orders expect the block
RESETMEM: ENTER LRM
        RAW  390051             ; rewind deck 1
RMRW:   JI   81, RMBLK0
        J    RMRW
RMBLK0: DBL  390021, TBUF       ; the loader block, not wanted
        CALL TWAIT1
        CLR  SVP
RMBLK:  DBL  390021, TBUF       ; a drum block
        CALL TWAIT1
        LDB  TBUF               ; obey its 80 order
        STB  RMSL
        J    RMSL
RMNEXT: DINC SVP
        DLD  SVP
        DSUB KNRB
        JI   1, RMEND
        J    RMBLK
RMEND:  CALL CACHEOFF
        RET  LRM
RMSL:   WORD 000000000000
        J    RMNEXT

; TWAIT1 - wait until deck 1 has read its block and come to rest
TWAIT1: ENTER LT1
TW1:    JI   72, TW1B
        J    TW1
TW1B:   JI   81, TW1OK
        J    TW1B
TW1OK:  RET  LT1
LT1:    WORD 000000000000

; CACHEOFF - forget every cached page (they have been written back or replaced)
CACHEOFF: ENTER LCO
        CLR  SVK
COLOOP: LDB  KFFFFH
        MOD  SVK
        STB  TAG
        MOD  SVK
        CLR  DIRTY
        DINC SVK
        DLD  SVK
        DSUB KNFR
        JI   1, CORET
        J    COLOOP
CORET:  LDB  KFFFFH
        STB  LASTPG
        CLR  PCC
        CLR  PCVAL
        RET  LCO

; PDEC7 - SVD := the drum decade of dynamic page SVP, 6 x SVP
PDEC7:  ENTER LP7
        DLD  SVP
        DADD SVP
        STB  SVD
        DADD SVD
        DADD SVD
        STB  SVD
        RET  LP7

; REWIND - rewind the save deck and wait until it is ready
REWIND: ENTER LRWD
        RAW  390052
RWDW:   JI   82, RWDOK
        J    RWDW
RWDOK:  RET  LRWD

; TWAITW / TWAITR - wait until the block has been written / read
TWAITW: ENTER LTW
TWW:    JI   70, TWW2
        J    TWW
TWW2:   JI   82, TWWOK
        J    TWW2
TWWOK:  RET  LTW
TWAITR: ENTER LTR
TWR:    JI   72, TWR2
        J    TWR
TWR2:   JI   82, TWROK
        J    TWR2
TWROK:  RET  LTR

; ALLF - B := FFFFFFFFFFFF, the end of block marker (0 - 1 in hex; kept out
; of the program as a word, since it would end the block it was loaded in)
ALLF:   ENTER LAF
        CLR  SVT
        LDB  SVT
        HSUB K1
        RET  LAF

; ---- overlay 5's data
SV1:    DEC  0
SVP:    DEC  0
SVD:    DEC  0
SVD2:   DEC  0
SVK:    DEC  0
SVT:    DEC  0
LRM:    WORD 000000000000
LMF:    WORD 000000000000
LCO:    WORD 000000000000
LP7:    WORD 000000000000
LRWD:   WORD 000000000000
LTW:    WORD 000000000000
LTR:    WORD 000000000000
LAF:    WORD 000000000000
KHB5:   DEC  HBUF+5
KRDA:   DRUMRD FRAMES, 6, 0
KWRA:   DRUMWR FRAMES, 6, 0
HBUF    EQU  FRAMES+120
; ---------------------------------------------------------------------
; MEMFLUSH - write back every changed frame
; ---------------------------------------------------------------------
MEMFLUSH: ENTER LMF
        CLR  IDX
MFLOOP: MOD  IDX
        DLD  DIRTY
        JI   1, MFNEXT
        MOD  IDX
        LDB  FRWR
        STB  FSLOT
        MOD  IDX
        LDB  TAG
        CALL PDECADE
        OR   FSLOT
        J    FSLOT
MFCLR:  MOD  IDX
        CLR  DIRTY
MFNEXT: DINC IDX
        DLD  IDX
        DSUB KNFR
        JI   1, MFRET
        J    MFLOOP
MFRET:  RET  LMF
FSLOT:  WORD 000000000000
        J    MFCLR
        ENDSEG
