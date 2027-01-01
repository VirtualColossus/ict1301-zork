; =====================================================================
; mem.asm - Zork on Flossie: Z-machine memory
;
; RDB   ZV := byte at Z-address ZA
; RDW   ZV := 16-bit word at ZA (big-endian; any alignment)
; WRB   byte at ZA := low two digits of ZV
; WRW   word at ZA := low four digits of ZV
; MEMFLUSH  write every changed page back to the drum
;
; ZA and ZV are binary (hex digits). Memory is in 256-byte pages of 64 words,
; 4 bytes a word in digits 5-12; page p is on the drum at decade 7p.
; Pages are cached in NFR IAS frames of 70 words, any page in any frame.
; The page used last is checked first; otherwise every frame's tag is
; compared; a page not cached replaces the one used longest ago, which is
; written back first if the game changed it.
;
; Needs the Mill Switch on Hex. The tables (T4X, T0X, SHB, TAG, FRADR ...)
; come from memtables.asm, which gen-memtables.js makes from the drum layout
; on every build. A copy for reading is in asm/generated/<game>/memtables.asm.
; =====================================================================

; ---------------------------------------------------------------------
; MEMADDR - find ZA: WA := IAS word address, KB := byte in word (0-3),
; LASTF := the frame. Brings the page in if it isn't cached.
; ---------------------------------------------------------------------
MEMADDR: ENTER LMA
        LDB  ZA
        SRBC 1              ; digit 0 into C
        STC  D0             ; address digit 0
        SRBC 1              ; digit 1 into C
        STC  D1             ; address digit 1
        STB  PG             ; page number (ZA shifted 2 digits)
        HSUB LASTPG
        JI   1, MAADDR      ; the page used last
        DLD  KNFR           ; look through the frames, NFR-1 down to 0
        STB  IDX
        LDB  PG             ; B holds PG through the search (78 keeps B)
        J    MASRCH
MALOOP: MOD  IDX
        HCMP TAG
        JI   1, MAFOUND
MASRCH: DDEC IDX
        JI   2, MALOOP
        JI   1, MALOOP
MAMISS: CALL PAGEIN         ; not cached: IDX := the frame it now fills (B = PG)
MAFOUND: STB LASTPG
        DLD  IDX
        STB  LASTF
        DINC CLOCK          ; frame LASTF used now
        LDB  CLOCK
        MOD  LASTF
        STB  USE
MAADDR: MOD  D1
        DLD  T4X            ; 4 x digit 1
        MOD  D0
        DADD T0X            ; + digit 0 div 4
        MOD  LASTF
        DADD FRADR          ; + where the frame starts
        STB  WA
        LDB  D0
        AND  M3
        STB  KB
LMA:    WORD 000000000000   ; link (the routine falls into it)

; ---------------------------------------------------------------------
; RDB / RDW
; ---------------------------------------------------------------------
RDB:    ENTER LRB
        CALL MEMADDR
        MOD  WA
        LDB  0
        STB  TMPW
        MOD  KB
        DLD  SHB            ; shift count for byte KB
        STB  SC
        LDB  TMPW
        MOD  SC
        SRB  0
        AND  M2
        STB  ZV
LRB:    WORD 000000000000   ; link (the routine falls into it)

RDW:    ENTER LRW
        CALL MEMADDR
        LDB  KB
        HSUB K3
        JI   1, RWSPLIT     ; byte 3: the word runs into the next memory word
        MOD  WA
        LDB  0
        STB  TMPW
        MOD  KB
        DLD  SHW
        STB  SC
        LDB  TMPW
        MOD  SC
        SRB  0
        AND  M4
        STB  ZV
        RET  LRW
RWSPLIT: CALL RDB
        LDB  ZV
        SLB  2
        STB  HI
        HINC ZA
        CALL RDB
        LDB  ZV
        OR   HI
        STB  ZV
        HDEC ZA
LRW:    WORD 000000000000   ; link (the routine falls into it)

; ---------------------------------------------------------------------
; WRB / WRW
; ---------------------------------------------------------------------
WRB:    ENTER LWB
        CALL MEMADDR
        CALL MARKD
        MOD  KB
        DLD  SHB
        STB  SC
        LDB  ZV
        AND  M2
        MOD  SC
        SLB  0              ; the byte, moved to its place
        STB  TMPV
        MOD  KB
        LDB  NMB            ; mask keeping the other bytes
        STB  TMPM
        MOD  WA
        LDB  0
        AND  TMPM
        OR   TMPV
        MOD  WA
        STB  0
LWB:    WORD 000000000000   ; link (the routine falls into it)

WRW:    ENTER LWW
        CALL MEMADDR
        LDB  KB
        HSUB K3
        JI   1, WWSPLIT
        CALL MARKD
        MOD  KB
        DLD  SHW
        STB  SC
        LDB  ZV
        AND  M4
        MOD  SC
        SLB  0
        STB  TMPV
        MOD  KB
        LDB  NMW
        STB  TMPM
        MOD  WA
        LDB  0
        AND  TMPM
        OR   TMPV
        MOD  WA
        STB  0
        RET  LWW
WWSPLIT: LDB ZV             ; high byte at ZA, low byte at ZA+1
        STB  WWV
        SRB  2
        STB  ZV
        CALL WRB
        HINC ZA
        LDB  WWV
        STB  ZV
        CALL WRB
        HDEC ZA
        LDB  WWV
        STB  ZV
LWW:    WORD 000000000000   ; link (the routine falls into it)

; MARKD - note that frame LASTF has changed, if its page is dynamic memory
MARKD:  ENTER LMD
        LDB  PG
        HSUB NDYNH
        JI   3, MDSET
        RET  LMD
MDSET:  DLD  K1
        MOD  LASTF
        STB  DIRTY
LMD:    WORD 000000000000   ; link (the routine falls into it)

; ---------------------------------------------------------------------
; PAGEIN - bring page PG into the frame used longest ago (IDX := it),
; writing its old page back first if that was changed
; ---------------------------------------------------------------------
PAGEIN: ENTER LPI
        CLR  IDX            ; find the frame with the smallest USE
        CLR  PVIC
        DLD  USE
        STB  PMIN
PIFIND: DINC IDX
        DLD  IDX
        DSUB KNFR
        JI   1, PIGOT
        MOD  IDX
        DLD  USE
        DSUB PMIN
        JI   2, PIFIND
        MOD  IDX
        DLD  USE
        STB  PMIN
        DLD  IDX
        STB  PVIC
        J    PIFIND
PIGOT:  DLD  PVIC
        STB  IDX
        MOD  IDX
        DLD  DIRTY
        JI   1, PICLEAN
        MOD  IDX            ; write the old page back: 80 frame / 07 its decade
        LDB  FRWR
        STB  WSLOT
        MOD  IDX
        LDB  TAG
        CALL PDECADE
        OR   WSLOT
        J    WSLOT
PICLEAN: LDB PG             ; read the new one: 81 frame / 07 its decade
        CALL PDECADE
        STB  PDEC
        MOD  IDX
        LDB  FRRD
        STB  RSLOT
        LDB  PDEC
        OR   RSLOT
        J    RSLOT
PIDONE: LDB  PG
        MOD  IDX
        STB  TAG
        MOD  IDX
        CLR  DIRTY
LPI:    WORD 000000000000   ; link (the routine falls into it)
WSLOT:  WORD 000000000000   ; drum write, built above
        J    PICLEAN
RSLOT:  WORD 000000000000   ; drum read, built above
        J    PIDONE

; PDECADE - B := decade of page B (hex) = KDYN0 + 7 x page, in decimal
PDECADE: ENTER LPD
        STB  PDP
        AND  M1             ; digit 0 (a decimal add makes it decimal)
        STB  PDN
        DLD  PDN
        STB  PDN
        LDB  PDP            ; + 16 x digit 1
        SRB  1
        AND  M1
        STB  PDT
        MOD  PDT
        DLD  HEX16
        DADD PDN
        STB  PDN
        LDB  PDP            ; + 256 x digit 2 (0 or 1)
        SRB  2
        AND  M1
        JI   1, PDX7
        DLD  PDN
        DADD K256
        STB  PDN
PDX7:   DLD  PDN            ; x 7 = x 8 - x 1
        DADD PDN
        STB  PDT
        DADD PDT
        STB  PDT
        DADD PDT
        DSUB PDN
        DADD KDYN0
LPD:    WORD 000000000000   ; link (the routine falls into it)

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

; ---------------------------------------------------------------------
; Data
; ---------------------------------------------------------------------
ZA:     WORD 000000000000   ; Z-address (hex)
ZV:     WORD 000000000000   ; value read or to write (hex)
WA:     DEC  0              ; IAS address of the memory word
KB:     DEC  0              ; byte in the word, 0-3
PG:     WORD 000000000000   ; page number (hex)
LASTPG: WORD 00000000FFFF   ; the page used last, and its frame
LASTF:  DEC  0
CLOCK:  DEC  0              ; counts accesses, for "used longest ago"
IDX:    DEC  0
D0:     WORD 000000000000
D1:     WORD 000000000000
TMP:    DEC  0
TMPW:   WORD 000000000000
TMPV:   WORD 000000000000
TMPM:   WORD 000000000000
SC:     DEC  0
HI:     WORD 000000000000
WWV:    WORD 000000000000
PDEC:   DEC  0
PDP:    WORD 000000000000
PDN:    DEC  0
PDT:    DEC  0
PVIC:   DEC  0
PMIN:   DEC  0
LMF:    WORD 000000000000
KNFR:   DEC  NFR
K256:   DEC  256
