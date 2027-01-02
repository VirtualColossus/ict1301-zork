; =====================================================================
; zmach.asm - Zork on Flossie, stage 3: the Z-machine (version 3)
;
; Fetch, decode and obey Z-machine instructions from PCZ. Uses mem.asm for
; memory and print.asm for text. Stops (function 11) at read, quit or restart,
; which come in later stages, or on an opcode it doesn't know.
;
; Values are 16-bit binary held as hex digits (00000000hhhh); counters and IAS
; addresses are decimal. The Z-machine stack is one value per IAS word from
; ZSTK; a call pushes a frame word (old frame, result variable, return PC) and
; its locals above it, so local v is at FPA + v.
;
; Symbols from the build: ZSTK (stack base), ZSTKEND, TBUF (10-word drum
; buffer), constants from zconst.asm (made from the layout).
; =====================================================================

; ---------------------------------------------------------------------
; Start
; ---------------------------------------------------------------------
ZSTART: CLR  ZSTK           ; (saved with the stack)
        DLD  KZSTK
        STB  FPA            ; no frame for the main routine
        DADD K1
        STB  SPA
        LDB  KINITPC
NEWPC:  STB  PCZ
        CLR  PCC            ; (PC moved: fetch afresh)
        CLR  PCVAL

; ---------------------------------------------------------------------
; The instruction loop
; ---------------------------------------------------------------------
MAIN:   LDB  PCZ
        STB  IPC            ; where this instruction starts (for traces)
        DINC CLOCK          ; the code's frame is in use
        LDB  CLOCK
        MOD  PCF
        STB  USE
        CALL FETCHB         ; the opcode
        SRBC 1
        STC  NUM            ; its low digit: which instruction
        STB  OPH            ; its top digit: the form and operand types
        MOD  OPH
        J    TTOP

; 00-7F long form: two operands, small constant (S) or variable (V). The table
; has fetched the first one's byte.
LSV:    STB  OP1
        J    L2V
LVV:    CALL READVAR
        STB  OP1
L2V:    CALL FETCHB
        CALL READVAR
        STB  OP2
        J    LDISP
LSS:    STB  OP1
        J    L2S
LVS:    CALL READVAR
        STB  OP1
L2S:    CALL FETCHB
        STB  OP2
LDISP:  DLD  K2             ; (je looks at the number of operands)
        STB  NOPS
        LDB  OPH
        AND  K1
        JI   1, LDA
        MOD  NUM
        J    T2OPB
LDA:    MOD  NUM
        J    T2OPA

; 80-AF short form: one operand
D1V:    CALL READVAR
D1S:    STB  OP1
        MOD  NUM
        J    T1OP

; C0-FF variable form: B = the operand types, two bits each from the top
VTYPES: SRBC 1
        STC  TB
        STB  HT
        CLR  NOPS
        MOD  HT
        DLD  T0X            ; (digit div 4)
        CALL GETOPT
        LDB  HT
        AND  K3
        CALL GETOPT
        MOD  TB
        DLD  T0X
        CALL GETOPT
        LDB  TB
        AND  K3
        CALL GETOPT
VDISP:  MOD  OPH
        J    TVAR-12

; GETOPT - fetch an operand of the type in B into OPV + NOPS
; (0 large, 1 small, 2 variable; 3 = no more: go and obey the instruction)
GETOPT: ENTER LGT
        HSUB K2
        JI   1, GOVAR
        JI   2, VDISP
        HADD K1
        JI   1, GOSMALL
        CALL FETCHW
        J    GOSAVE
GOVAR:  CALL FETCHB
        CALL READVAR
        J    GOSAVE
GOSMALL: CALL FETCHB
GOSAVE: MOD  NOPS
        STB  OPV
        DINC NOPS
LGT:    WORD 000000000000   ; link (the routine falls into it)

; ---------------------------------------------------------------------
; Fetching from PC
; ---------------------------------------------------------------------
; FETCHB - B := the next byte
FETCHB: ENTER LFB
        DDEC PCC            ; one byte fewer in the word in hand
        JI   3, FBLOAD      ; (none was left)
FBGET:  LDB  PCW            ; the next byte is in digits 1-2
        RAW  580010         ; the byte to B, the other bytes to the top of C
        AND  M2             ; (58 fills B with 9s when the byte is 50-9F)
        STC  PCW
        HINC PCZ
LFB:    WORD 000000000000   ; link (the routine falls into it)
FBLOAD: DLD  PCVAL          ; the next word: in the same frame?
        JI   1, FBSLOW
        LDB  PCZ
        AND  M2
        JI   1, FBSLOW      ; a new page
        MOD  PCF
        LDB  TAG
        HSUB PCPG
        JI   1, FBNEXT
        J    FBSLOW         ; the frame has been given to another page
FBNEXT: DINC PCWA
        MOD  PCWA
        LDB  0
        RAW  540002         ; circulate: the bytes to the top, the count to the bottom
        STB  PCW
        AND  M2             ; bytes left after this one (4, or 0 at byte FF)
        STB  PCC
        J    FBGET
FBSLOW: LDB  PCZ            ; find the PC's page and remember where it is
        STB  ZA
        CALL MEMADDR
        LDB  PG
        STB  PCPG
        DLD  LASTF
        STB  PCF
        DLD  WA
        STB  PCWA
        MOD  WA
        LDB  0
        STB  TMPW
        MOD  KB             ; the byte to the top: shift 2 + KB digits
        SLB  2
        STB  PCW
        LDB  TMPW           ; bytes left: the word's count less the byte
        SRB  10
        MOD  KB
        DSUB TR
        STB  PCC
        DLD  K1
        STB  PCVAL
        J    FBGET

; FETCHW - B, ZV := the next two bytes
FETCHW: ENTER LFW
        CALL FETCHB
        SLB  2
        STB  FWHI
        CALL FETCHB
        OR   FWHI
        STB  ZV
LFW:    WORD 000000000000   ; link (the routine falls into it)

; ---------------------------------------------------------------------
; Variables: READVAR variable B -> B and ZV, WRITEVAR B -> variable VN.
; Indicator 11 set: variable 0 is the top of the stack, not a push or pop
; (READVAR11 sets it first; the caller unsets it).
; ---------------------------------------------------------------------
READVAR11: ENTER LRV
        SET  11
        J    RVGO
READVAR: ENTER LRV
RVGO:   STB  VN
        HLD  VN
        JI   1, RVSTK
        HSUB K10H
        JI   3, RVLOC
        CALL GLOBADDR
        CALL RDW
        RET  LRV
RVLOC:  CALL LOCADDR
        MOD  LA
        LDB  0
        STB  ZV
        RET  LRV
RVSTK:  JI   11, RVTOP
        DDEC SPA            ; pop
RVTOP:  DLD  SPA
        DSUB K1
        STB  LA
        JI   11, RVT2
        DLD  SPA
        STB  LA
RVT2:   MOD  LA
        LDB  0
        STB  ZV
LRV:    WORD 000000000000   ; link (the routine falls into it)

WRITEVAR: ENTER LWV
        AND  M4
        STB  ZV
        HLD  VN
        JI   1, WVSTK
        HSUB K10H
        JI   3, WVLOC
        CALL GLOBADDR
        CALL WRW
        RET  LWV
WVLOC:  CALL LOCADDR
        LDB  ZV
        MOD  LA
        STB  0
        RET  LWV
WVSTK:  JI   11, WVTOP
        LDB  ZV             ; push
        MOD  SPA
        STB  0
        DINC SPA
        RET  LWV
WVTOP:  DLD  SPA
        DSUB K1
        STB  LA
        LDB  ZV
        MOD  LA
        STB  0
LWV:    WORD 000000000000   ; link (the routine falls into it)

LOCADDR: ENTER LLA          ; LA := FPA + VN (1-15, made decimal first)
        DLD  VN
        DADD FPA
        STB  LA
LLA:    WORD 000000000000   ; link (the routine falls into it)

GLOBADDR: ENTER LGA         ; ZA := globals + 2 (VN - 16)
        LDB  VN
        HADD VN
        HADD KGLOBM
        STB  ZA
LGA:    WORD 000000000000   ; link (the routine falls into it)

; ---------------------------------------------------------------------
; Results and branches
; ---------------------------------------------------------------------
; STORERES - store B in the variable named by the next byte, then carry on
STORERES: STB RV
        CALL FETCHB
        STB  VN
        LDB  RV
        CALL WRITEVAR
        J    MAIN

; BRTRUE / BRFALSE - branch on the condition, then carry on
BRTRUE: CLR  COND           ; COND: 0 = true, 80 = false
        J    BRANCH
BRFALSE: COPY K80H, 1, COND
BRANCH: CALL FETCHB
        STB  BB
        AND  K40H
        JI   1, BRLONG
        LDB  BB             ; one byte: offset 0-63
        AND  K3FH
        STB  BOFF
        J    BRTEST
BRLONG: CALL FETCHB         ; two bytes: 14-bit signed offset
        STB  ZV
        LDB  BB
        AND  K3FH
        SLB  2
        STB  BOFF
        LDB  ZV
        OR   BOFF
        AND  K2000H
        JI   1, BRTEST
        LDB  BOFF
        HSUB K4000H
        STB  BOFF
BRTEST: LDB  BB             ; branch when the condition matches bit 7
        HADD COND
        AND  K80H
        JI   1, MAIN
BRTAKE: HLD  BOFF
        JI   1, ZRFALSE
        HSUB K1
        JI   1, ZRTRUE
        LDB  PCZ
        HADD BOFF
        HSUB K2
        J    NEWPC

; ---------------------------------------------------------------------
; Calls and returns
; ---------------------------------------------------------------------
; ZCALL: HLD  OP1 is in the dispatch table
ZCALL:  JI   1, STORERES     ; calling 0 returns false (B is 0)
        CALL FETCHB         ; result variable
        STB  SVN
        LDB  FPA            ; frame word: old FPA, result variable, return PC
        SLB  8
        STB  HT
        LDB  SVN
        SLB  6
        OR   HT
        LDB  PCZ
        OR   HT
        MOD  SPA
        STB  0
        DLD  SPA
        STB  FPA
        DINC SPA
        LDB  OP1            ; routine address = 2 x packed address
        HADD OP1
        STB  ZA
        CALL RDB
        LDB  ZA
        HADD K1
        STB  PCZ
        CLR  PCC            ; (PC moved: fetch afresh)
        CLR  PCVAL
        DLD  ZV
        STB  NLOC           ; number of locals (now decimal)
        DLD  K1
        STB  I
ZCLOOP: DLD  NLOC
        JI   1, MAIN
        CALL FETCHW         ; initial value
        DLD  I
        DSUB NOPS
        JI   3, ZCARG
        J    ZCPUSH
ZCARG:  MOD  I              ; an argument replaces it
        LDB  OPV
        STB  ZV
ZCPUSH: LDB  ZV
        MOD  SPA
        STB  0
        DINC SPA
        DINC I
        DDEC NLOC
        J    ZCLOOP

ZRTRUE: DLD  K1
        STB  RV
        J    ZRET
ZRFALSE: CLR RV
; ZRET - return RV from the current routine
ZRET:   MOD  FPA
        LDB  0
        STB  HT
        DLD  FPA
        STB  SPA
        LDB  HT
        AND  M5
        STB  PCZ
        CLR  PCC            ; (PC moved: fetch afresh)
        CLR  PCVAL
        LDB  HT
        SRB  6
        AND  M2
        STB  VN
        LDB  HT
        SRB  8
        STB  FPA
        LDB  RV
        CALL WRITEVAR
        J    MAIN

; ---------------------------------------------------------------------
; 2OP instructions
; ---------------------------------------------------------------------
; ZJE: DLD  K1 is in the dispatch table
ZJE:    STB  I
ZJELP:  DLD  I
        DSUB NOPS
        JI   1, BRFALSE
        MOD  I
        LDB  OPV
        HSUB OP1
        JI   1, BRTRUE
        DINC I
        J    ZJELP

; ZJL: LDB  OP1 is in the dispatch table
ZJL:    STB  SXA
        LDB  OP2
        STB  SXB
        CALL SCMP           ; B := signed OP1 - OP2
        JI   3, BRTRUE
        J    BRFALSE
; ZJG: LDB  OP1 is in the dispatch table
ZJG:    STB  SXA
        LDB  OP2
        STB  SXB
        CALL SCMP
        JI   2, BRTRUE
        J    BRFALSE

; SCMP - B := sign-extended SXA minus sign-extended SXB (indicators set)
SCMP:   ENTER LSC
        LDB  SXB
        HADD K8000H
        AND  M4
        STB  SXB
        LDB  SXA
        HADD K8000H
        AND  M4
        HSUB SXB
LSC:    WORD 000000000000   ; link (the routine falls into it)

; ZDECCHK: LDB OP1 is in the dispatch table
ZDECCHK: CALL READVAR11
        HSUB K1
        CALL ICSTORE
        JI   3, BRTRUE      ; branch if now less
        J    BRFALSE
; ZINCCHK: LDB OP1 is in the dispatch table
ZINCCHK: CALL READVAR11
        HADD K1
        CALL ICSTORE
        JI   2, BRTRUE      ; branch if now greater
        J    BRFALSE
; ICSTORE - write B back to the variable, then compare it with OP2
ICSTORE: ENTER LIC
        STB  SXA            ; (SCMP takes its low 16 bits)
        CALL WRITEVAR
        UNSET 11
        LDB  OP2
        STB  SXB
        CALL SCMP
LIC:    WORD 000000000000   ; link (the routine falls into it)

; ZJIN: LDB  OP1 is in the dispatch table
ZJIN:   STB  ON
        CALL OBJADDR
        HADD K4
        STB  ZA
        CALL RDB
        HSUB OP2
        JI   1, BRTRUE
        J    BRFALSE

; ZTEST: LDB  OP1 is in the dispatch table
ZTEST:  AND  OP2
        HSUB OP2
        JI   1, BRTRUE
        J    BRFALSE

; ZOR: LDB  OP2 is in the dispatch table
ZOR:    STB  HT
        LDB  OP1
        OR   HT
        J    STORERES
; ZAND: LDB  OP1 is in the dispatch table
ZAND:   AND  OP2
        J    STORERES

; ZTATTR: CALL ATTRADDR is in the dispatch table
ZTATTR: CALL RDB
        AND  AMASK
        JI   1, BRFALSE
        J    BRTRUE
; ZSATTR: CALL ATTRADDR is in the dispatch table
ZSATTR: CALL RDB
        LDB  AMASK
        STB  HT
        LDB  ZV
        OR   HT
        CALL WRB
        J    MAIN
; ZCATTR: CALL ATTRADDR is in the dispatch table
ZCATTR: CALL RDB
        LDB  KFFH
        HSUB AMASK
        STB  HT
        LDB  ZV
        AND  HT
        CALL WRB
        J    MAIN

; ZSTORE: LDB  OP1 is in the dispatch table
ZSTORE: STB  VN
        SET  11
        LDB  OP2
        CALL WRITEVAR
        UNSET 11
        J    MAIN

; ZLOADW: LDB  OP2 is in the dispatch table
ZLOADW: HADD OP2
        HADD OP1
        AND  M4
        STB  ZA
        CALL RDW
        J    STORERES
; ZLOADB: LDB  OP2 is in the dispatch table
ZLOADB: HADD OP1
        AND  M4
        STB  ZA
        CALL RDB
        J    STORERES

; ZGPROP: CALL FINDPROP is in the dispatch table
ZGPROP: HLD  PA
        JI   1, ZGPDEF
        CALL PROPLEN
        LDB  PA
        STB  ZA
        DLD  PLEN
        DSUB K1
        JI   1, ZGPB
        CALL RDW
        J    STORERES
ZGPB:   CALL RDB
        J    STORERES
ZGPDEF: LDB  OP2            ; default: word p-1 of the defaults table
        HSUB K1
        STB  HT
        HADD HT
        HADD KOBJT
        STB  ZA
        CALL RDW
        J    STORERES

; ZGPADDR: CALL FINDPROP is in the dispatch table
ZGPADDR: LDB  PA
        J    STORERES

; ZADD: LDB  OP1 is in the dispatch table
ZADD:   HADD OP2
        AND  M4
        J    STORERES
; ZSUB: LDB  OP1 is in the dispatch table
ZSUB:   HSUB OP2
        AND  M4
        J    STORERES

; ZMUL - OP1 x OP2, 16 bits, a hex digit of OP2 at a time
; ZMUL: CLR  RV is in the dispatch table
ZMUL:   DLD  K4
        STB  I
        LDB  OP2
        STB  MY
UMLOOP: LDB  RV
        SLB  1
        AND  M4
        STB  RV
        LDB  MY             ; top digit of what's left
        SRB  3
        AND  M1
        STB  MD
        LDB  MY
        SLB  1
        AND  M4
        STB  MY
UMADD:  HLD  MD
        JI   1, UMNEXT
        LDB  RV
        HADD OP1
        AND  M4
        STB  RV
        LDB  MD
        HSUB K1
        STB  MD
        J    UMADD
UMNEXT: DDEC I
        JI   1, UMRET
        J    UMLOOP
UMRET:  LDB  RV
        J    STORERES

; ---------------------------------------------------------------------
; 1OP instructions
; ---------------------------------------------------------------------
; ZJZ: HLD  OP1 is in the dispatch table
ZJZ:    JI   1, BRTRUE
        J    BRFALSE

; ZGSIB: DLD  K5 is in the dispatch table
ZGSIB:  J    ZGREL
ZGCHILD: DLD K6             ; get_child: byte 6
ZGREL:  STB  HT2
        LDB  OP1
        STB  ON
        CALL OBJADDR
        HADD HT2
        STB  ZA
        CALL RDB
        STB  RV
        CALL FETCHB         ; store it, then branch if it isn't 0
        STB  VN
        LDB  RV
        CALL WRITEVAR
        HLD  RV
        JI   1, BRFALSE
        J    BRTRUE
; ZGPARENT: LDB OP1 is in the dispatch table
ZGPARENT: STB  ON
        CALL OBJADDR
        HADD K4
        STB  ZA
        CALL RDB
        J    STORERES

; ZGPLEN: HLD  OP1 is in the dispatch table
ZGPLEN: JI   1, STORERES
        LDB  OP1
        STB  PA
        CALL PROPLEN
        DLD  PLEN
        J    STORERES

; ZINC: LDB  OP1 is in the dispatch table
ZINC:   CALL READVAR11
        HADD K1
        J    ZINCDEC
; ZDEC: LDB  OP1 is in the dispatch table
ZDEC:   CALL READVAR11
        HSUB K1
ZINCDEC: CALL WRITEVAR
        UNSET 11
        J    MAIN

; ZPADDR: LDB  OP1 is in the dispatch table
ZPADDR: STB  PRA
        CALL PRINTADDR
        J    MAIN
; ZPPADDR: LDB OP1 is in the dispatch table
ZPPADDR: HADD OP1
        STB  PRA
        CALL PRINTADDR
        J    MAIN

; ZPOBJ: LDB  OP1 is in the dispatch table
ZPOBJ:  STB  ON
        CALL OBJADDR
        HADD K7
        STB  ZA
        CALL RDW            ; property table
        STB  ZA
        CALL RDB            ; length of the name
        JI   1, MAIN
        LDB  ZA
        HADD K1
        STB  PRA
        CALL PRINTMEM
        J    MAIN

; ZRETV: LDB  OP1 is in the dispatch table
ZRETV:  STB  RV
        J    ZRET

; ZJUMP: LDB  OP1 is in the dispatch table
ZJUMP:  HADD K8000H
        AND  M4
        HSUB K8000H
        HADD PCZ
        HSUB K2
        J    NEWPC

; ZLOAD: LDB  OP1 is in the dispatch table
ZLOAD:  CALL READVAR11
        UNSET 11
        J    STORERES

; ZNOT: LDB  KFFFFH is in the dispatch table
ZNOT:   HSUB OP1
        J    STORERES

; ---------------------------------------------------------------------
; 0OP instructions
; ---------------------------------------------------------------------
; ZPRRET: CALL PRINLINE is in the dispatch table
ZPRRET: CLR  CODE
        CALL OUTC
        J    ZRTRUE

; PRINLINE - print the text after the opcode and step over it
PRINLINE: ENTER LPL
        LDB  PCZ
        STB  PRA
        CALL MEMPTR
        LDB  PCZ
        HADD SLEN
        STB  PCZ
        CLR  PCC            ; (PC moved: fetch afresh)
        CLR  PCVAL
        CALL PRINTS
LPL:    WORD 000000000000   ; link (the routine falls into it)

; ZRETPOP: DDEC SPA is in the dispatch table
ZRETPOP: MOD  SPA
        LDB  0
        STB  RV
        J    ZRET
; ZNEWLN: CLR  CODE is in the dispatch table
ZNEWLN: CALL OUTC
        J    MAIN

; ---------------------------------------------------------------------
; VAR instructions
; ---------------------------------------------------------------------
; ZSTOREW: LDB OP2 is in the dispatch table
ZSTOREW: HADD OP2
        HADD OP1
        AND  M4
        STB  ZA
        LDB  OP3
        STB  ZV
        CALL WRW
        J    MAIN
; ZSTOREB: LDB OP2 is in the dispatch table
ZSTOREB: HADD OP1
        AND  M4
        STB  ZA
        LDB  OP3
        CALL WRB
        J    MAIN
; ZPCHAR: LDB  OP1 is in the dispatch table
ZPCHAR: STB  PCH
        CALL PRCHAR
        J    MAIN
; ZPUSH: LDB  OP1 is in the dispatch table
ZPUSH:  MOD  SPA
        STB  0
        DINC SPA
        J    MAIN
; ZPULL: DDEC SPA is in the dispatch table
ZPULL:  MOD  SPA
        LDB  0
        STB  ZV
        LDB  OP1
        STB  VN
        SET  11
        LDB  ZV
        CALL WRITEVAR
        UNSET 11
        J    MAIN

; ---------------------------------------------------------------------
; Overlays: rarely used instructions live on the drum and are read into
; the IAS at OVLA when wanted. Each stub loads its overlay, then jumps.
; ---------------------------------------------------------------------
OVL1:   ENTER LOVL
        DLD  K1
        J    OVLOAD
OVL2:   ENTER LOVL
        DLD  K2
        J    OVLOAD
OVL3:   ENTER LOVL
        DLD  K3
        J    OVLOAD
OVL4:   ENTER LOVL
        DLD  K4
        J    OVLOAD
OVL5:   ENTER LOVL
        DLD  K5
OVLOAD: DCMP CUROVL         ; overlay wanted: B
        JI   1, LOVL        ; already there
        STB  CUROVL
        MOD  CUROVL
        LDB  OVLT           ; its drum transfer (OVLT + n)
        STB  OVSLOT
OVSLOT: WORD 000000000000
LOVL:   WORD 000000000000   ; link (the routine falls into it)

; ---------------------------------------------------------------------
; Stops: quit, restart and unknown opcodes (later stages)
; ---------------------------------------------------------------------
ZQUIT:  CALL FLUSHW
        STOP
        J    ZQUIT
ZBADOP  EQU  ZQUIT          ; an opcode Zork never uses: stop

; ---------------------------------------------------------------------
; Objects
; ---------------------------------------------------------------------
; OBJADDR - B := address of object ON (also in OA)
OBJADDR: ENTER LOA
        LDB  ON             ; 9 x ON + (object table + 62 - 9)
        HADD ON
        STB  OA
        HADD OA
        STB  OA
        HADD OA
        HADD ON
        HADD KOBJB
        STB  OA
LOA:    WORD 000000000000   ; link (the routine falls into it)

; ATTRADDR - ZA := byte holding attribute OP2 of object OP1, AMASK := its bit
ATTRADDR: ENTER LAA
        LDB  OP1
        STB  ON
        CALL OBJADDR
        LDB  OP2            ; byte = attribute div 8 = 2 x digit 1 + (digit 0 >= 8)
        SRB  1
        STB  HT
        HADD HT
        STB  HT
        LDB  OP2
        AND  K8
        JI   1, AA1
        LDB  HT
        HADD K1
        STB  HT
AA1:    LDB  OA
        HADD HT
        STB  ZA
        LDB  OP2
        AND  K7
        STB  HT
        MOD  HT
        LDB  BITMASK
        STB  AMASK
LAA:    WORD 000000000000   ; link (the routine falls into it)

; FIRSTPROP - ZA := address of the first property of object ON
FIRSTPROP: ENTER LFP
        CALL OBJADDR
        HADD K7
        STB  ZA
        CALL RDW
        STB  ZA
        CALL RDB            ; name length in words
        HADD ZV
        HADD ZA
        HADD K1
        STB  ZA
LFP:    WORD 000000000000   ; link (the routine falls into it)

; FINDPROP - PA := address of property OP2's data in object OP1, or 0
FINDPROP: ENTER LFI
        LDB  OP1
        STB  ON
        CALL FIRSTPROP
FILOOP: CALL RDB            ; size byte
        JI   1, FINONE
        LDB  ZV
        AND  K1FH
        HSUB OP2
        JI   1, FIFOUND
        JI   3, FINONE      ; numbers go down: it isn't here
        LDB  ZV             ; next: ZA + 1 + length
        SRB  1
        STB  HT
        MOD  HT
        LDB  PLENT
        HADD ZA
        HADD K1
        STB  ZA
        J    FILOOP
FIFOUND: LDB ZA
        HADD K1
        STB  PA
        RET  LFI
FINONE: CLR  PA
LFI:    WORD 000000000000   ; link (the routine falls into it)

; PROPLEN - PLEN := length (decimal 1-8) of the property whose data is at PA
PROPLEN: ENTER LPN
        LDB  PA
        HSUB K1
        STB  ZA
        CALL RDB
        SRB  1
        STB  HT
        MOD  HT
        DLD  PLENT
        STB  PLEN
LPN:    WORD 000000000000   ; link (the routine falls into it)

; ---------------------------------------------------------------------
; Arithmetic
; ---------------------------------------------------------------------
; ---------------------------------------------------------------------
; Text
; ---------------------------------------------------------------------
; MEMPTR - TPTR (and SLEN for inline text) for the string whose first
; Z-word is at PRA in memory (its BCD index, see the layout)
MEMPTR: ENTER LMP
        LDB  PRA
        STB  ZA
        CALL RDW
        AND  K7FFFH
        STB  SIX            ; decimal digits
        DSUB K2000
        JI   3, MPINL
        DLD  SIX
        DSUB K5000
        JI   3, MPHIGH
        DLD  SIX            ; 5000-: low half of the names table
        DSUB K5000
        DADD KSTRN
        CALL DRUMWORD
        AND  M6
        STB  TPTR
        RET  LMP
MPHIGH: DLD  SIX            ; 2000-4999: high half
        DSUB K2000
        DADD KSTRN
        CALL DRUMWORD
        SRB  6
        STB  TPTR
        RET  LMP
MPINL:  DLD  SIX            ; 0-1999: inline strings, with their length
        DADD KSTRI
        CALL DRUMWORD
        AND  M6
        STB  TPTR
        LDB  DW
        SRB  8
        STB  SLEN
LMP:    WORD 000000000000   ; link (the routine falls into it)

; PRINTMEM - print the string at PRA in memory
PRINTMEM: ENTER LPM
        CALL MEMPTR
        CALL PRINTS
LPM:    WORD 000000000000   ; link (the routine falls into it)

; PRINTADDR - print the string at byte address PRA: in memory, or in the
; strings area (found in the sorted table by SEARCH)
PRINTADDR: ENTER LPA
        LDB  PRA
        HSUB KSTRA
        JI   3, PAMEM
        DLD  KSTRAT
        STB  STBASE
        DLD  KNAREA
        STB  STN
        DLD  K6
        STB  SSH
        LDB  PRA
        STB  SKEY
        CALL SEARCH
        AND  M6
        STB  TPTR
        CALL PRINTS
        RET  LPA
PAMEM:  CALL PRINTMEM
LPA:    WORD 000000000000   ; link (the routine falls into it)

; SEARCH - in the sorted drum table of STN words from STBASE, whose key is
; each word shifted right SSH digits, find the last entry <= SKEY:
; SI := its index, DW := the entry. Steps of 100, then 10, then 1.
SEARCH: ENTER LSE
        CLR  SI
        DLD  K100
        STB  SSTEP
SEST:   DLD  SI
        DADD SSTEP
        STB  SJ
        DSUB STN
        JI   3, SEPROBE
        J    SENEXT
SEPROBE: DLD SJ
        DADD STBASE
        CALL DRUMWORD
        MOD  SSH
        SRB  0
        HSUB SKEY
        JI   2, SENEXT      ; past it
        DLD  SJ
        STB  SI
        J    SEST
SENEXT: DLD  SSTEP
        DSUB K1
        JI   1, SEDONE
        LDB  SSTEP
        SRB  1
        STB  SSTEP
        J    SEST
SEDONE: DLD  SI
        DADD STBASE
        CALL DRUMWORD
LSE:    WORD 000000000000   ; link (the routine falls into it)

; PRCHAR - print ZSCII character PCH (its one-word string in zsciiOut)
PRCHAR: ENTER LPC
        CALL ZPTR
        CALL PRINTS
LPC:    WORD 000000000000   ; link (the routine falls into it)
; ZPTR - TPTR := where character PCH's string is: zsciiOut + 16 x digit 1 + digit 0
ZPTR:   ENTER LZP
        LDB  PCH
        SRB  1
        AND  K7
        STB  HT
        MOD  HT
        DLD  HEX16
        DADD KZOUT
        STB  HT2
        LDB  PCH
        AND  M1
        STB  HT
        DLD  HT             ; (made decimal first)
        DADD HT2
        STB  TPTR
LZP:    WORD 000000000000   ; link (the routine falls into it)

; DRUMWORD - B, DW := drum word B (decimal), through print.asm's decade buffer
DRUMWORD: ENTER LDW
        SRBC 1              ; B := the decade, C := the word in it
        STC  TOFF
        STB  DEC
        CALL LOADDEC
        MOD  TOFF
        LDB  BUF
        STB  DW
LDW:    WORD 000000000000   ; link (the routine falls into it)

