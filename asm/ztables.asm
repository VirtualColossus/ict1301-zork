; ztables.asm - dispatch tables for zmach.asm (placed at TABLES)
; ---------------------------------------------------------------------
; Dispatch tables: a word per opcode number. Each is a jump, or the
; instruction's first order and then the jump to the rest of it (Roger Holmes's
; suggestion: it saves a word when the rest is an even number of orders).
; TTOP is indexed by the opcode's top digit: it fetches the first operand or
; the operand types, as that digit says.
; ---------------------------------------------------------------------
        ORG  TABLES
        TALIGN 15
T2OPA:  JW   ZBADOP         ; 2OP 00
        DLD  K1
        J    ZJE
        LDB  OP1
        J    ZJL
        LDB  OP1
        J    ZJG
        LDB OP1
        J    ZDECCHK
        LDB OP1
        J    ZINCCHK
        LDB  OP1
        J    ZJIN
        LDB  OP1
        J    ZTEST
        LDB  OP2
        J    ZOR
        LDB  OP1
        J    ZAND
        CALL ATTRADDR
        J    ZTATTR         ; 0A
        CALL ATTRADDR
        J    ZSATTR
        CALL ATTRADDR
        J    ZCATTR
        LDB  OP1
        J    ZSTORE
        CALL OVL2
        J    ZINSERT
        LDB  OP2
        J    ZLOADW         ; 0F
; indexed by C-F from TVAR-12, whose last digit must be 0-4: here it is TABLES + 4
TVAR:
        MOD  NUM
        J    T2OPA
        MOD  NUM
        J    T2OPB
        MOD  NUM
        J    TVARA
        MOD  NUM
        J    TVARB
        TALIGN 8
T2OPB:  LDB  OP2
        J    ZLOADB         ; 2OP 10
        CALL FINDPROP
        J    ZGPROP
        CALL FINDPROP
        J    ZGPADDR
        CALL OVL2
        J    ZGNPROP
        LDB  OP1
        J    ZADD
        LDB  OP1
        J    ZSUB
        CLR  RV
        J    ZMUL
        CALL OVL1
        J    ZDIV
        CALL OVL1
        J    ZMOD           ; 18
        TALIGN 15
T1OP:   HLD  OP1
        J    ZJZ
        DLD  K5
        J    ZGSIB
        JW   ZGCHILD
        LDB OP1
        J    ZGPARENT
        HLD  OP1
        J    ZGPLEN
        LDB  OP1
        J    ZINC
        LDB  OP1
        J    ZDEC
        LDB  OP1
        J    ZPADDR
        JW   ZBADOP
        CALL OVL2
        J    ZREMOVE
        LDB  OP1
        J    ZPOBJ
        LDB  OP1
        J    ZRETV
        LDB  OP1
        J    ZJUMP
        LDB OP1
        J    ZPPADDR
        LDB  OP1
        J    ZLOAD
        LDB  KFFFFH
        J    ZNOT
        TALIGN 13
T0OP:   JW   ZRTRUE
        JW   ZRFALSE
        CALL PRINLINE
        J    MAIN
        CALL PRINLINE
        J    ZPRRET
        JW   MAIN
        CALL OVL5
        J    ZSAVE          ; save: magnetic tape, deck 2
        CALL OVL5
        J    ZRESTORE       ; restore: magnetic tape, deck 2
        CALL OVL5
        J    ZRESTART
        DDEC SPA
        J    ZRETPOP
        DDEC SPA
        J    MAIN
        JW   ZQUIT
        CLR  CODE
        J    ZNEWLN
        JW   MAIN           ; show_status: no status line
        JW   BRTRUE         ; verify
        TALIGN 11
TVARA:  HLD  OP1
        J    ZCALL
        LDB OP2
        J    ZSTOREW
        LDB OP2
        J    ZSTOREB
        CALL OVL2
        J    ZPUTPROP
        CALL OVL3
        J    ZSREAD
        LDB  OP1
        J    ZPCHAR
        CALL OVL1
        J    ZPNUM
        CALL OVL1
        J    ZRANDOM
        LDB  OP1
        J    ZPUSH
        DDEC SPA
        J    ZPULL
        JW   MAIN           ; split_window
        JW   MAIN           ; set_window
        TALIGN 5
TVARB:  JW   ZBADOP
        JW   ZBADOP
        JW   ZBADOP
        JW   MAIN           ; output_stream
        JW   MAIN           ; input_stream
        JW   MAIN           ; sound_effect
        TALIGN 15
TTOP:
        CALL FETCHB
        J    LSS
        CALL FETCHB
        J    LSS
        CALL FETCHB
        J    LSV
        CALL FETCHB
        J    LSV
        CALL FETCHB
        J    LVS
        CALL FETCHB
        J    LVS
        CALL FETCHB
        J    LVV
        CALL FETCHB
        J    LVV
        CALL FETCHW
        J    D1S
        CALL FETCHB
        J    D1S
        CALL FETCHB
        J    D1V
        MOD  NUM
        J    T0OP
        CALL FETCHB
        J    VTYPES
        CALL FETCHB
        J    VTYPES
        CALL FETCHB
        J    VTYPES
        CALL FETCHB
        J    VTYPES
TABEND:
