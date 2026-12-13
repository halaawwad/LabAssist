"""Deterministic reviewed-content compiler. No network, DB, AI or student-data writes.
Published wiring and compositional configurations are distinct; no physical/simulation claims.
"""
import json,hashlib,itertools
from pathlib import Path
ROOT=Path(__file__).resolve().parents[3]
DATA=ROOT/'backend/api/src/circuit-advisory/data'
k=json.loads((DATA/'wiring-knowledge.v5.json').read_text('utf-8'))
catalog=json.loads((ROOT/'mobile/assets/data/hardware.json').read_text('utf-8'))['models']
models={m['id']:m for m in catalog}
k['version']='wiring-knowledge-2026-12-09-v6'
audit=json.loads((ROOT/'docs/acceptance/wiring-acquisition-audit.json').read_text('utf-8'))
fetched={s['id']:s for s in audit['sources'] if s['status']=='fetched-unreviewed'}
NEW=[
('hc-sr04-elecfreaks','ElecFreaks HC-SR04 module','hc-sr04',[1,2,3],'Unversioned; cached 2026-12-09','5 V supply, 15 mA working current; trigger input and echo output; measure cycles >60 ms; clone thresholds not established.'),
('kingbright-red','Kingbright WP7113ID','led-red',[1,2,3],'DSAF0012 V14A / date printed 01/08/2026','At 25 C and IF=10mA: VF typical1.9 V maximum2.3 V; absolute DC IF30mA and PD75mW are stress ratings, not target current.'),
('esp8266ex','Espressif ESP8266EX v7.1','esp8266-module',[1,24],'7.1 / 2025-11','Bare chip operating2.5-3.6V; VIH>=0.75VIO,VIL<=0.25VIO; table19, PDF24. Never transferred to NodeMCU VIN or module regulator.'),
('adafruit-dht','Adafruit DHT sensor connection guide','dht22',[],'Last edited 2026-04-15; snapshot2026-12-09','DHT data on Arduino D2 with external10k pullup; VCC3.3-5V in guide; logical3-pin projection excludes the bare sensor NC.'),
('adafruit-pir','Adafruit PIR Arduino reference','pir',[],'Snapshot2026-12-09','Documented example connects module power5V, ground, and outputD2. Generic HC-SR501 timing/levels still need exact variant.'),
('adafruit-ldr','Adafruit photocell divider','ldr-bare',[],'2024-03-08; snapshot2026-12-09','LDR and10k form divider to ADC; response requires measured light-resistance curve, not a universal lux calibration.'),
('adafruit-oled','Adafruit OLED revision distinctions','oled',[],'2024-03-08; snapshot2026-12-09','Old0.96 OLED is3.3V-only. V2 marked5V-ready has regulator; STEMMA QT auto-reset differs. Generic4-pin board cannot inherit these features.'),
('sparkfun-soil','SparkFun original soil sensor SEN-13322','soil',[],'Snapshot2026-12-09','Original3-pin VCC/GND/SIG analog board recommends3.3-5V and intermittent power to limit corrosion. No DO; not interchangeable with4-pin comparator board.'),
('arduino-fade','Arduino external LED PWM Fade','led',[],'Snapshot2026-12-09','D9 through220ohm to LED anode; cathode to GND. Duty cycle is behavior, not evidence of higher allowable current.'),
('arduino-pullup','Arduino InputPullupSerial','push-button',[],'Snapshot2026-12-09','D2 input with internal pull-up; momentary contact between D2 and GND. Active-low input; no external pull-down in this topology.'),
('arduino-calibration','Arduino analog calibration example','ldr-bare',[],'Snapshot2026-12-09','Text contradicts analog2 versus analog0. Treat as unresolved reference until diagram is checked; no automatic circuit promotion.'),
('arduino-smoothing','Arduino potentiometer smoothing','potentiometer',[],'Snapshot2026-12-09','Same physical5V/GND/A0 potentiometer topology as AnalogInput. Additional algorithm source, not a second unique wiring circuit.'),
('ti-txs0108','TI TXS0108E translator','structural',[1,6],'SCES642L / 2024-11','VCCA1.4-3.6V,VCCB1.65-5.5V,VCCA<=VCCB. Requires OE/startup and capacitive loading checks. No compatible catalog model; cannot silently insert it.')]
for id,title,scope,pages,rev,text in NEW:
 s=fetched[id]
 k['evidence'].append(dict(id=id,title=title,url=s['url'],section=('PDF pages '+','.join(map(str,pages))) if pages else 'Named guide wiring/pinout section',scope=scope,text=text,verifiedOn='2026-12-09',authority='manufacturer' if pages else 'publisher',documentId=title,documentRevision=rev,pages=pages,verificationStatus='source_checked',sha256=s['sha256'],license='Factual paraphrase only; original code/diagrams not redistributed'))
E={e['id']:e for e in k['evidence']}
def fact(id,model,pins,quantity,kind,source,conditions,**values):
 e=E[source];k['facts'].append(dict(id=id,model=model,modelVersion=1,pins=pins,quantity=quantity,ratingKind=kind,evidenceIds=[source],sourceReferences=[dict(evidenceId=source,documentRevision=e['documentRevision'],pages=e['pages'])],verificationStatus='source_checked',conditions=conditions,**values))
# Separate actual quantity/condition records; no fabricated minimums from nominal/typical values.
fact('hcsr04-nominal-supply','hc-sr04',['VCC'],'nominal_module_supply','nominal','hc-sr04-elecfreaks',['ElecFreaks documented module only; range tolerance unspecified'],value=5,unit='V')
fact('hcsr04-working-current','hc-sr04',['VCC'],'working_current','nominal','hc-sr04-elecfreaks',['Working current as stated; not stall/inrush/maximum'],value=.015,unit='A')
fact('hcsr04-trigger','hc-sr04',['TRIG'],'trigger_minimum_pulse','recommended','hc-sr04-elecfreaks',['TTL trigger; exact input threshold unspecified'],min=10,unit='us')
fact('hcsr04-cycle','hc-sr04',['TRIG'],'measurement_cycle','recommended','hc-sr04-elecfreaks',['Use over60ms; boundary60 is not included'],min=60,unit='ms',minimumExclusive=True)
fact('hcsr04-roles','hc-sr04',['VCC','TRIG','ECHO','GND'],'connector_roles','capability','hc-sr04-elecfreaks',['Confirm board silkscreen orientation before assembly'],mapping={'VCC':'supply','TRIG':'input','ECHO':'output','GND':'return'})
for id,q,val,unit in [('vf-typ','forward_voltage_typical',1.9,'V'),('vf-max','forward_voltage_maximum',2.3,'V')]:fact('wp7113id-'+id,'led-red',['ANODE','CATHODE'],q,'nominal','kingbright-red',['WP7113ID only; TA25C; IF10mA; not a global VF bound for all currents'],value=val,unit=unit,variantId='kingbright-wp7113id')
for id,q,val,unit in [('if-abs','continuous_forward_current',.030,'A'),('pd-abs','power_dissipation',.075,'W'),('vr-abs','reverse_voltage',5,'V')]:fact('wp7113id-'+id,'led-red',['ANODE','CATHODE'],q,'absolute_maximum','kingbright-red',['WP7113ID at25C; derating required; not a recommended design point'],max=val,unit=unit,variantId='kingbright-wp7113id')
fact('esp8266-chip-supply','esp8266-module',[],'bare_chip_supply','recommended','esp8266ex',['ESP8266EX chip only; no module VCC/VIN binding'],min=2.5,max=3.6,unit='V')
fact('esp8266-vih','esp8266-module',[],'bare_chip_high_threshold_ratio','recommended','esp8266ex',['VIO operating domain; PDF24 table5-1; no NodeMCU analog divider assumptions'],min=.75,unit='V/VIO')
fact('esp8266-vil','esp8266-module',[],'bare_chip_low_threshold_ratio','recommended','esp8266ex',['VIO operating domain; PDF24 table5-1'],max=.25,unit='V/VIO')
fact('esp8266-io-current','esp8266-module',[],'bare_chip_io_current_limit','pinout_limit','esp8266ex',['PDF24 IMAX12mA; aggregate/pad conditions must be separately checked'],max=.012,unit='A')
for model in ['dht11','dht22']:
 fact(model+'-guide-supply',model,['VCC'],'guide_supply','recommended','adafruit-dht',['Selected sensor described by guide; not a universal clone specification'],min=3.3,max=5,unit='V')
 fact(model+'-data-pullup',model,['DATA'],'external_pullup','recommended','adafruit-dht',['Data to compatible VCC; verify any onboard parallel pullup'],value=10000,unit='ohm')
fact('pir-guide-power','pir',['VCC'],'reference_operating_point','nominal','adafruit-pir',['Guide module only; output high threshold/range not specified'],value=5,unit='V')
fact('ldr-divider-reference','ldr-bare',['P1','P2'],'resistive_divider_topology','capability','adafruit-ldr',['LDR to power;10k to ground; midpoint to ADC; calibrate actual cell'],mapping={'P1':'power','P2':'divider-node'})
fact('soil-sen13322-power','soil',[],'selected_board_supply','recommended','sparkfun-soil',['SEN13322 original3-pin only; catalog4-pinDO remains unbound'],min=3.3,max=5,unit='V')
fact('txs-vcca','structural',[],'translator_a_supply','recommended','ti-txs0108',['TXS0108E only; VCCA<=VCCB; no catalog footprint'],min=1.4,max=3.6,unit='V')
fact('txs-vccb','structural',[],'translator_b_supply','recommended','ti-txs0108',['TXS0108E only; startup/load constraints required'],min=1.65,max=5.5,unit='V')
# Each installed component is individually classified; generic parts get an explicit parameter contract, never a guessed data sheet.
required={
 'controller':['exact_board_revision','power_entry','supply_current_budget','logic_thresholds','GPIO_mode','aggregate_GPIO_limit','ADC_reference'],
 'sensor':['exact_module_schematic','supply_range','logic_thresholds','consumption_by_mode','output_topology','pullups','measurement_conditions'],
 'passive':['part_number_or_measured_value','resistance_tolerance','power_rating','temperature_derating','physical_terminal_mapping'],
 'motor':['rated_voltage','running_current','stall_current','inductance_or_suppression','driver_current_limit','startup_conditions'],
 'relay':['module_trigger_polarity','coil_voltage_current','input_threshold_current','JD_VCC_jumper','isolation_schematic','contact_DC_load_derating','flyback_path'],
 'driver':['exact_module_revision','logic_supply','motor_supply','input_thresholds','channel_current_limit','thermal_conditions','protection_schematic','jumpers'],
 'display':['exact_module_revision','supply_and_backlight_current','logic_voltage','interface_mode','address_or_pinmap','pullups','backlight_resistor'],
 'source':['voltage_tolerance','continuous_current','current_limit','transient_response','isolation','reverse_current_protection'],
 'wireless':['exact_module_revision','supply_peak_current','logic_thresholds','protocol_mode','antenna_variant','startup_straps']}
profiles=[]
for m in catalog:
 id=m['id'];category=m['category']
 family=('controller' if id in ['arduino-uno','arduino-nano','arduino-mega','esp32','esp8266','raspberry-pi-4'] else 'driver' if category=='Motor Drivers' or id=='xl4015' else 'relay' if id.startswith('relay') else 'source' if id in ['power-source','s-60-12'] else 'wireless' if category=='Wireless' else 'motor' if id in ['dc-motor','stepper','water-pump','sg90','mg995','buzzer'] else 'display' if category=='Displays & LEDs' else 'passive' if category=='Passive & Input' or id in ['breadboard','breadboard-400','ldr-bare','push-button'] else 'sensor')
 fields=list(required[family]);special=[]
 if id in ['breadboard','breadboard-400']:fields=['physical_strip_continuity','split_rail_map','contact_current_rating'];special=['Catalog internalNet is logical connectivity, not physical continuity evidence.']
 if id.startswith('led-'):fields=['exact_LED_part','forward_curve_at_current_temperature','recommended_current','absolute_current','series_resistor','common_anode_or_cathode_if_RGB']
 if id=='seven-seg':special=['Common-anode versus common-cathode must be selected; one resistor per illuminated segment.']
 if id=='tb6600':special=['TB6600HG chip is not a boxed driver; optocoupler resistors, supply limits and DIP tables require box documentation.']
 if id=='soil':special=['SEN13322 has3pins and no DO; catalog4pin comparator variant cannot silently use that pin map.']
 if id=='s-60-12':special=['Mains is outside static low-voltage validation; manufacturer and protective earth must be established.']
 if id=='rfid-rc522':special=['Catalog3V3 direction=out is a legacy rendering observation; common reader power is an input only after exact module is selected.']
 pinrows=[dict(canonicalIndex=i,canonicalName=p['name'],catalogKind=p['kind'],catalogDirection=p.get('dir'),physicalNumber=p.get('physicalNumber'),electricalRoleVerified=False) for i,p in enumerate(m['pins'])]
 sources=sorted({f['evidenceIds'][0] for f in k['facts'] if f['model']==id})
 profiles.append(dict(model=id,modelVersion=1,catalogName=m['name'],manufacturer=None,partNumber=None,moduleRevision=None,identityStatus='requires_explicit_selection',family=family,pins=pinrows,requiredParameters=fields,sourceIds=sources,knownIncompatibilities=special,commonPatterns=[],operatingEnvelopeComplete=False))
# Explicit selections do not change model or connector IDs and do not attest the physical specimen.
variants=[]
def variant(id,model,maker,pn,scope,sources,pinMap,properties,missing):
 variants.append(dict(id=id,model=model,modelVersion=1,manufacturer=maker,partNumber=pn,revision=scope,evidenceIds=sources,pinMap=pinMap,properties=properties,verificationStatus='documented_selected_variant',requiresExplicitSelection=True,physicalSpecimenVerified=False,missingInformation=missing))
for model,pn,src in [('arduino-uno','A000066','uno-io'),('arduino-nano','A000005','nano-pinout'),('arduino-mega','A000067','mega-pinout')]:
 variant(model+'-official',model,'Arduino',pn,'Official classic board family; revision must match document',[src],{p['name']:p['name'] for p in models[model]['pins']},{'logicNominalV':5,'powerEntries':['usb','VIN'],'VINRecommendedV':[7,12]},['Actual USB negotiated current','Regulator dissipation and downstream total load','Exact assembly revision'])
variant('kingbright-wp7113id','led-red','Kingbright','WP7113ID','V14A',['kingbright-red'],{'ANODE':'anode','CATHODE':'cathode'},{'vfAt10mA25C':{'typ':1.9,'max':2.3},'absoluteDCForwardA':.030,'absolutePowerW':.075},['No global minimum VF specified','Derating outside25C','Actual LED current from nonlinear I/V and GPIO VOH'])
variant('elecfreaks-hcsr04','hc-sr04','ElecFreaks','HC-SR04','Unversioned source; silkscreen must match',['hc-sr04-elecfreaks'],dict(VCC='5V',TRIG='trigger input',ECHO='echo output',GND='return'),{'supplyNominalV':5,'workingCurrentA':.015},['Input thresholds','Echo VOH/VOL','Supply tolerance and peak current'])
for model in ['dht11','dht22']:
 variant('adafruit-guide-'+model,model,'Aosong sensor as used in Adafruit guide',model.upper(),'Guide wiring; module regulator not assumed',['adafruit-dht'],{'VCC':'bare pin1','DATA':'bare pin2','GND':'bare pin4'},{'guideSupplyV':[3.3,5],'externalPullupOhms':10000},['Exact sensor suffix and DC table','Any onboard pullup','Module connector order'])
variant('ti-lm35-basic','lm35','Texas Instruments','LM35','SNIS159H; package suffix required',['lm35-supply'],dict(VS='+VS',OUT='VOUT',GND='GND'),{'recommendedSupplyV':[4,30],'gainVPerC':.01},['Package and accuracy suffix','Output loading','Negative-temperature range requires different circuit'])
for pi in ['3-model-b-plus','4-model-b']:
 variant('raspberry-pi-'+pi,'raspberry-pi-4','Raspberry Pi',pi,'Select actual board; header mapping shared',['pi-header'],{p['name']:str(p.get('physicalNumber','verify header')) for p in models['raspberry-pi-4']['pins']},{'gpioNominalV':3.3,'headerPositions':40,'fiveVoltTolerant':False},['Board-specific power supply recommendation','No analog input converter in this catalog model'])
for m in profiles:
 if not any(v['model']==m['model'] for v in variants):
  variants.append(dict(id='configured-'+m['model'],model=m['model'],modelVersion=1,manufacturer=None,partNumber=None,revision=None,evidenceIds=m['sourceIds'],verificationStatus='user_configurable_unverified',requiresExplicitSelection=True,physicalSpecimenVerified=False,pinMap={},properties={},missingInformation=m['requiredParameters']))
k['componentParameterProfiles']=profiles;k['electricalVariants']=variants
k['identityResolutions']=[dict(model='raspberry-pi-4',catalogDisplayName='Raspberry Pi3 ModelB+',resolution='Legacy stable renderer ID retained; electrical identity must explicitly select Pi3B+ or Pi4B',variantIds=['raspberry-pi-3-model-b-plus','raspberry-pi-4-model-b'],connectorIndicesChanged=False,defaultSelection=None)]
# No full physical component attestation is fabricated.
for s in k['componentSpecs']:
 ids=sorted(set(s['evidenceIds']+[f['evidenceIds'][0] for f in k['facts'] if f['model']==s['model']]))
 s['evidenceIds']=ids
 if ids:s['verificationStatus']='partial_source_documentation'
for p in k['profiles']:p['verifiedFactIds']=[f['id'] for f in k['facts'] if f['model']==p['model']]
# Add genuinely different published topologies; Smoothing is intentionally not duplicated.
def published(id,title,parts,connections,source,location,conditions,roles=None):
 k['referenceCircuits'].append(dict(id=id,title=title,parts=parts,connections=connections,evidenceIds=[source],sourceLocation=location,verificationStatus='source_checked_wiring_only',physicalValidation=False,conditions=conditions,knownLimitations=['Logical canonical adaptation only; exact module selection/physical ordering required','No physical or simulator run is claimed'],pinRoles=roles or {}))
def part(id,model,**x):return dict(id=id,type=model,modelVersion=1,x=0,z=0,rot=0,**x)
published('arduino-fade-pwm','Arduino D9 PWM LED',[part('u','arduino-uno'),part('r','resistor-220',resistance=220),part('l','led-red')],[['u','D9','r','P1'],['r','P2','l','ANODE'],['l','CATHODE','u','GND1']],'arduino-fade','Circuit paragraph',['Declared USB5V supply','D9 PWM; LED and resistor ratings required'],{'u':{'D9':'output'}})
published('arduino-internal-pullup','Arduino active-low internal pullup button',[part('u','arduino-uno'),part('s','push-button',enabled=False)],[['u','D2','s','P1'],['s','P2','u','GND1']],'arduino-pullup','Circuit and internal pullup paragraph',['D2 input with internal pullup enabled; no external pulldown','Physical contact mapping required'],{'u':{'D2':'input'}})
for model in ['dht11','dht22']:
 published('adafruit-'+model+'-pullup','Adafruit '+model+' with external10k',[part('u','arduino-uno'),part('s',model),part('r','resistor-10k',resistance=10000)],[['u','5V','s','VCC'],['u','GND1','s','GND'],['u','D2','s','DATA'],['r','P1','s','VCC'],['r','P2','s','DATA']],'adafruit-dht','Connecting to a DHTxx Sensor',['DATA bidirectional protocol; GPIO changes direction during transaction','Guide sensor selection and onboard pullups must match'])
published('adafruit-pir-arduino','Adafruit PIR on D2',[part('u','arduino-uno'),part('s','pir')],[['u','5V','s','VCC'],['u','GND1','s','GND'],['u','D2','s','OUT']],'adafruit-pir','Using a PIR with Arduino',['5V guide module; verify output logic before substitution'],{'u':{'D2':'input'}})
# Define power and operating inputs for old references, retaining their documentary boundary.
for c in k['referenceCircuits']:
 c['analysisConditions']={'pinFunctions':{}}
 u=next((p for p in c['parts'] if p['type']=='arduino-uno'),None)
 if u:c['analysisConditions']['externalBoardPower']={u['id']:{'entry':'usb','voltageV':5,'currentLimitA':.5,'operatingCondition':'Explicit example assumption: enumerated USB5V source; available current must be verified'}}
 for p in c['parts']:
  if p['type'].startswith('resistor-'):
   p['resistance']=10000 if p['type']=='resistor-10k' else 220
   c['analysisConditions'].setdefault('resistorPowerW',{})[p['id']]=.25
 for edge in c['connections']:
  if u and edge[0]==u['id'] and edge[1].startswith(('D','A')):
   fn='adc' if edge[1].startswith('A') else 'gpio-input' if any(p['type'] in ['push-button','pir'] for p in c['parts']) else 'pwm' if c['id']=='arduino-fade-pwm' else 'gpio-output'
   if any(p['type'] in ['dht11','dht22'] for p in c['parts']):continue # time-varying direction is not a static output mode
   c['analysisConditions']['pinFunctions'].setdefault(u['id'],{})[edge[1]]=fn
 c['resolvedInformation']=['External USB entry modeled explicitly where present','Declared resistor values and0.25W power assumption recorded','GPIO roles declared except time-varying DHT data']
 c['remainingInformation']=['USB availability, thermal/current envelopes and physical variants must still be checked','Declared example parameters are not manufacturer ratings']
k['releaseNotes']=['Adds explicit per-component parameter contracts and selected electrical identities; no catalog or model mutations.','Published references, rule-derived compositions, synthetic tests and physical/simulation evidence are separate.']
# Library is persisted separately to avoid loading thousands of circuits on each advisory request.
(DATA/'wiring-knowledge.v6.json').write_text(json.dumps(k,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'release':k['version'],'facts':len(k['facts']),'sources':len(k['evidence']),'profiles':len(profiles),'variants':len(variants),'published':len(k['referenceCircuits'])}))

features=[
 ('status','led-red','gpio-output','Visual status',['led-series','kingbright-red']),
 ('button','push-button','gpio-input','User control',['arduino-button']),
 ('light','ldr-bare','adc','Ambient light',['adafruit-ldr']),
 ('setting','potentiometer','adc','Manual set point',['arduino-analog']),
 ('temperature','lm35','adc','Analog temperature',['lm35-supply']),
 ('motion','pir','gpio-input','Occupancy detection',['adafruit-pir']),
 ('climate','dht22','bidirectional-data','Humidity and temperature',['adafruit-dht']),
 ('distance','hc-sr04','pulse-echo','Obstacle ranging',['hc-sr04-elecfreaks']),
 ('pressure','bmp280','i2c','Air pressure',['bmp280-chip','i2c-standard']),
 ('orientation','mpu6050','i2c','Robot tilt and acceleration',['mpu6050-chip','i2c-standard']),
 ('screen','oled','i2c','Local readout',['adafruit-oled','i2c-standard']),
 ('servo','sg90','servo-control','Position actuator',['sg90-maker'])]
patterns=[]
for id,model,interface,purpose,evidence in features:
 patterns.append(dict(id=id,model=model,interface=interface,purpose=purpose,evidenceIds=evidence,classification='rule_derived_pattern',preconditions=['Select exact component/module and verify canonical-to-physical terminal mapping','Provide power/logic/current/thermal parameters required by its profile','Controller resource and I/O function must be available'],claims=['Functional connection pattern, not full circuit safety proof']))
for id,evidence,req in [
 ('shared-ground',['net-rules'],['Join only intended low-voltage reference domains; isolation is an explicit alternative']),
 ('power-distribution',['net-rules'],['Known regulated source voltage, every load current, source and wire ratings']),
 ('i2c-pullups',['i2c-standard'],['Pullups to compatible rail; unique addresses; total parallel resistance; timing and capacitance']),
 ('spi-shared-bus',['mfrc522-chip'],['MOSI/MISO/SCK roles, unique CS, compatible levels and inactive MISO high impedance']),
 ('uart-crossed',['catalog-connectors'],['TX to RX, RX to TX; compatible thresholds, common reference, matching baud/format']),
 ('pwm-output',['uno-i2c'],['PWM-capable pin, load interface and duty/frequency requirements']),
 ('voltage-divider',['net-rules'],['Known resistor values/tolerances, high-impedance load; not a power regulator']),
 ('logic-level-shift',['ti-txs0108'],['Exact translator absent from catalog; cannot instantiate until modeled and mapped']),
 ('motor-hbridge',['l298-scope'],['Exact module schematic, flyback path, motor stall current, thermal and supply limits']),
 ('relay-contact-control',['net-rules'],['Exact coil/trigger/JD_VCC/isolation schematic; contact DC load rating; no mains support']),
 ('independent-domains',['net-rules'],['Do not parallel supply positives; intentional shared reference or verified isolation']),
 ('pulldown',['arduino-button'],['Known10k to ground and mode input; switch contact to compatible supply'])]:
 patterns.append(dict(id=id,interface=id,evidenceIds=evidence,classification='rule_derived_pattern',preconditions=req,instantiationStatus='requires_parameters' if id not in ['logic-level-shift','motor-hbridge','relay-contact-control'] else 'unsupported_until_exact_model_bound'))
controllers=['arduino-uno','arduino-nano','arduino-mega']
recipes=[]
for board in controllers:
 for n in range(1,5):
  for selected in itertools.combinations(features,n):
   ids=[f[0] for f in selected]
   recipes.append(dict(id=board+'--'+'+'.join(ids),controller=board,features=ids,classification='rule_derived',purpose=' + '.join(f[3] for f in selected),evidenceIds=sorted(set([('uno-i2c' if board=='arduino-uno' else 'nano-pinout' if board=='arduino-nano' else 'mega-pinout')]+[e for f in selected for e in f[4]])),assumptions=['USB supply explicitly declared, not wired to VIN','Functional assembly of independently sourced patterns; not a published full-system design','Selected module pin map, bus thresholds and power budgets must be established'],simulationVerified=False,physicallyTested=False))
# Resource-distinct larger systems: not arbitrary pin permutations; selected function sets differ.
for selected in itertools.combinations(features,7):
 ids=[f[0] for f in selected]
 recipes.append(dict(id='arduino-mega--'+'+'.join(ids),controller='arduino-mega',features=ids,classification='rule_derived',purpose='Integrated instrument: '+' + '.join(f[3] for f in selected),evidenceIds=sorted(set(['mega-pinout']+[e for f in selected for e in f[4]])),assumptions=['Independent functional requirements, shared address-compatible I2C bus','USB and downstream source budget must be declared','No simulation or physical result'],simulationVerified=False,physicallyTested=False))
# 3.3V systems only use non-ADC features; do not pretend Pi has built-in ADC or NodeMCU A0 is unrestricted.
for board in ['esp32','esp8266','raspberry-pi-4']:
 applicable=[f for f in features if f[0] in ['status','button','motion','pressure','orientation','screen']]
 for n in range(1,5):
  for selected in itertools.combinations(applicable,n):
   recipes.append(dict(id=board+'--'+'+'.join(f[0] for f in selected),controller=board,features=[f[0] for f in selected],classification='rule_derived',purpose='3.3V domain: '+' + '.join(f[3] for f in selected),evidenceIds=sorted(set(['net-rules']+[e for f in selected for e in f[4]])),assumptions=['Explicit board variant and3.3V interface domain; no5V GPIO','Exact module regulator/pull-up/logic map must be selected','Pi identity and ESP8266 board labels require explicit selection'],simulationVerified=False,physicallyTested=False))
# Multiple controllers are separate functional acquisition hubs. UART is a named additional connection pattern, not joined power rails.
for featuresA,featuresB in [(list(range(7)),list(range(5,12))), (list(range(8)),list(range(4,12))), (list(range(9)),list(range(3,12)))]:
 recipes.append(dict(id='dual-mega--'+'+'.join(features[i][0] for i in featuresA)+'--'+'+'.join(features[i][0] for i in featuresB),controller='arduino-mega',features=[features[i][0] for i in featuresA],secondHub={'controller':'arduino-mega','features':[features[i][0] for i in featuresB]},classification='rule_derived',purpose='Distributed acquisition/control hubs with crossed UART and independent USB power domains',evidenceIds=sorted(set(['mega-pinout','net-rules']+[e for f in features for e in f[4]])),assumptions=['Independent5V supply positives never joined','Shared low-voltage signal ground; no galvanic isolation claim','UART3 TX14/RX15, baud and framing must match','Every module selection and current budget remains required'],simulationVerified=False,physicallyTested=False))
lib=dict(schemaVersion=1,version=k['version']+'-library',knowledgeVersion=k['version'],classificationPolicy={'manufacturer_facts':'facts in knowledge release','published_reference':'documentary wiring only, not complete safety or simulation','rule_derived':'functional composition with explicit prerequisite checks','simulation_verified':'empty; no simulator executed','physically_tested':'empty; no physical evidence supplied','synthetic_tests':'separate wiring-scenarios.ts, never included as references'},patterns=patterns,configurations=recipes,simulationVerifiedCircuits=[],physicallyTestedCircuits=[],publishedReferenceIds=[c['id'] for c in k['referenceCircuits']])
# Count semantic content, not IDs/pins/names. Canonical feature sets determine identity.
keys=[(r['controller'],tuple(r['features']),json.dumps(r.get('secondHub'),sort_keys=True)) for r in recipes]
assert len(keys)==len(set(keys))
body=json.dumps(lib,ensure_ascii=False,separators=(',',':'))+'\n'
(DATA/'wiring-circuit-library.v6.json').write_bytes(body.encode('utf-8'))
k['libraryManifest']=dict(version=lib['version'],file='wiring-circuit-library.v6.json',contentSha256=hashlib.sha256(body.encode()).hexdigest(),configurations=len(recipes),patterns=len(patterns),classification='rule_derived with unresolved prerequisites; not verified reference circuits')
for m in profiles:m['commonPatterns']=[f[0] for f in features if f[1]==m['model']]
(DATA/'wiring-knowledge.v6.json').write_text(json.dumps(k,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(json.dumps({'ruleDerivedConfigurations':len(recipes),'patterns':len(patterns),'libraryBytes':len(body.encode()),'duplicates':len(keys)-len(set(keys))}))
